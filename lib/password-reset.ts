import "server-only";
import { createHmac } from "node:crypto";
import bcrypt from "bcryptjs";
import { after } from "next/server";
import { replacePassword } from "@/lib/account-security";
import { isAdmin } from "@/lib/admin";
import { sendPasswordChangedEmail, sendPasswordResetEmail } from "@/lib/email";
import { hasPassword, PASSWORD_HASH_COST } from "@/lib/password";
import { findPasswordProblem } from "@/lib/password-policy";
import { LINK_LIFETIME_SECONDS } from "@/lib/password-reset-limit";
import { prisma } from "@/lib/prisma";
import { logServerError } from "@/lib/server-log";
import { isSameSessionStamp, sessionStamp } from "@/lib/session-stamp";

const TOKEN_PATTERN = /^([A-Za-z0-9_-]{1,64})\.(\d{10})\.([0-9a-f]{64})$/;

export type PasswordResetError = "RESET_LINK_INVALID" | "PASSWORD_SHORT" | "PASSWORD_LONG" | "PASSWORD_SAME";
type Result = { readonly ok: true; readonly value: { readonly userId: string } } | { readonly ok: false; readonly error: PasswordResetError };
const failed = (error: PasswordResetError) => ({ ok: false, error }) as const;

const nowSeconds = () => Math.floor(Date.now() / 1000);
const select = { id: true, email: true, emailVerified: true, passwordHash: true } as const;

/** 이메일로 재설정할 수 있는 상태인가. 메일을 보낼 준비가 모두 되어 있을 때만 열린다. */
export function isPasswordResetOpen(): boolean {
  const { PASSWORD_RESET_ENABLED, RESEND_API_KEY, EMAIL_FROM, NEXTAUTH_URL = "" } = process.env;
  return PASSWORD_RESET_ENABLED === "true" && Boolean(RESEND_API_KEY && EMAIL_FROM) && URL.canParse(NEXTAUTH_URL) && new URL(NEXTAUTH_URL).protocol === "https:";
}

/** 메일에 넣는 주소. 요청이 보낸 주소가 아니라 설정한 주소로만 만든다. */
const siteUrl = (path: string) => new URL(path, process.env.NEXTAUTH_URL).toString();

/** 현재 로그인 지문에 묶는다 — 저장된 비밀번호 값이 바뀌면 그 전에 만든 링크가 모두 끝나므로 따로 저장하지 않는다. */
function signLink(userId: string, expiresAt: number, passwordHash: string | null): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Missing auth secret");
  return createHmac("sha256", secret).update(`password-reset:v1:${userId}:${expiresAt}:${sessionStamp(userId, passwordHash)}`).digest("hex");
}

/** 메일만으로 되찾을 수 있는 회원인가. 관리자는 Google 로그인으로만 되찾는다. */
const canResetByEmail = (member: { readonly email: string; readonly emailVerified: boolean }) => member.emailVerified && !isAdmin(member.email);

/**
 * 응답을 보낸 뒤에 실행한다. 응답 시간과 내용이 회원 여부에 따라 달라지지 않게 한다.
 * NOTE: 여기서 던진 오류는 Next가 원문 그대로 찍으므로 모두 잡아 종류만 남긴다.
 */
export function runAfterResponse(task: () => Promise<void>): void {
  after(async () => {
    try {
      await task();
    } catch (error) {
      logServerError("[password-reset] after response failed:", error);
    }
  });
}

/** 받을 수 있는 회원에게만 링크를 보낸다. 보내지 않은 이유는 돌려주지도 남기지도 않는다. */
export async function sendResetLink(email: string): Promise<void> {
  const member = await prisma.user.findUnique({ where: { email }, select });
  if (!member || !canResetByEmail(member)) return;
  const expiresAt = nowSeconds() + LINK_LIFETIME_SECONDS;
  // 주소의 # 뒤는 서버로 전송되지 않는다.
  const link = `${siteUrl("/reset-password")}#token=${member.id}.${expiresAt}.${signLink(member.id, expiresAt, member.passwordHash)}`;
  const result = await sendPasswordResetEmail(member.email, link);
  if (!result.success) logServerError("[password-reset] link mail failed:", result.error);
}

export async function resetPassword(token: string, newPassword: string): Promise<Result> {
  const [, userId, expires, signature] = TOKEN_PATTERN.exec(token) ?? [];
  if (!userId || !signature || nowSeconds() >= Number(expires)) return failed("RESET_LINK_INVALID");
  const member = await prisma.user.findUnique({ where: { id: userId }, select });
  if (!member || !canResetByEmail(member)) return failed("RESET_LINK_INVALID");
  if (!isSameSessionStamp(signature, signLink(userId, Number(expires), member.passwordHash))) return failed("RESET_LINK_INVALID");

  const problem = findPasswordProblem(newPassword);
  if (problem) return failed(problem === "short" ? "PASSWORD_SHORT" : "PASSWORD_LONG");
  if (hasPassword(member.passwordHash) && (await bcrypt.compare(newPassword, member.passwordHash))) return failed("PASSWORD_SAME");
  const saved = await replacePassword(userId, member, await bcrypt.hash(newPassword, PASSWORD_HASH_COST));
  return saved.ok ? { ok: true, value: { userId } } : failed("RESET_LINK_INVALID");
}

/** 새 비밀번호가 저장된 뒤 부른다. 발송에 실패해도 바꾼 비밀번호는 그대로다. */
export function notifyPasswordChanged(userId: string): void {
  if (!isPasswordResetOpen()) return;
  runAfterResponse(async () => {
    const member = await prisma.user.findUnique({ where: { id: userId }, select });
    if (!member) return;
    const result = await sendPasswordChangedEmail(member.email, siteUrl("/forgot-password"));
    if (!result.success) logServerError("[password-reset] notice mail failed:", result.error);
  });
}
