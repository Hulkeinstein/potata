import "server-only";
import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { isFreshGoogleAuth } from "@/lib/benefits/google-reauth";
import { createLockedPassword, hasPassword, PASSWORD_HASH_COST } from "@/lib/password";
import { findPasswordProblem } from "@/lib/password-policy";
import { canCompleteOnboarding } from "@/lib/prelaunch-access";
import { prisma } from "@/lib/prisma";
import { MemberWriteError, writeAsMember } from "@/lib/member-write";
import { consumeSharedRateLimit, DAY_MS } from "@/lib/rate-limit";

const CONFIRM_WINDOW_MS = 10 * 60 * 1000;
const CONFIRM_LIMIT = 5;
const CONFIRM_DAILY_LIMIT = 20;

export type AccountSecurityError =
  | "NOT_SIGNED_IN"
  | "PASSWORD_SHORT"
  | "PASSWORD_LONG"
  | "PASSWORD_SAME"
  | "WRONG_PASSWORD"
  | "GOOGLE_CONFIRM_REQUIRED"
  | "CONFIRM_LIMIT"
  | "ACCOUNT_CHANGED";

type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: AccountSecurityError };
const failed = (error: AccountSecurityError) => ({ ok: false, error }) as const;

/** 본인 확인 방법. 방법에 따라 결과가 다르므로 서버가 짐작하지 않고 요청이 밝힌다. */
export type Confirmation = { readonly method: "password"; readonly currentPassword: string } | { readonly method: "google" };

export interface AccountRequest {
  readonly userId: string;
  /** 화면이 보여 준 회원의 이메일. 다른 탭에서 계정이 바뀌었으면 지금 로그인한 회원과 다르다. */
  readonly shownEmail: string;
  readonly signInId: string;
  readonly googleAuthTime: number | undefined;
  readonly confirmation: Confirmation;
}

export interface AccountSecurityStatus {
  readonly email: string;
  readonly hasPassword: boolean;
  /** 방금 Google에서 본인 확인을 했는가. 화면 표시용이고, 저장할 때 다시 판정한다. */
  readonly googleConfirmed: boolean;
  /** 지금 이 회원의 Google 로그인이 받아들여지는가(auth.ts의 signIn callback과 같은 기준). */
  readonly googleAvailable: boolean;
}

export const findMember = (id: string, db: Pick<Prisma.TransactionClient, "user"> = prisma) =>
  db.user.findUnique({ where: { id }, select: { email: true, emailVerified: true, passwordHash: true, onboardingCompletedAt: true } });
type Member = NonNullable<Awaited<ReturnType<typeof findMember>>>;

const isGoogleAvailable = (member: Member) => member.onboardingCompletedAt !== null || canCompleteOnboarding(member);

export async function getAccountSecurity(userId: string, googleAuthTime: number | undefined): Promise<Result<AccountSecurityStatus>> {
  const member = await findMember(userId);
  if (!member) return failed("NOT_SIGNED_IN");
  return {
    ok: true,
    value: {
      email: member.email,
      hasPassword: hasPassword(member.passwordHash),
      googleConfirmed: isFreshGoogleAuth(googleAuthTime, Date.now()),
      googleAvailable: isGoogleAvailable(member),
    },
  };
}

async function consumeConfirmationAttempt({ userId, signInId }: AccountRequest): Promise<boolean> {
  // 로그인마다 따로 센다 — 한 기기가 횟수를 다 써도 새로 로그인한 본인은 막히지 않는다.
  // 두 시간창은 UTC 자정에 시작 시각이 같아지므로 key를 나눠야 서로 섞이지 않는다.
  const id = `${userId}:${signInId}`;
  return (await consumeSharedRateLimit(`account-confirm:${id}`, CONFIRM_LIMIT, CONFIRM_WINDOW_MS)).allowed &&
    (await consumeSharedRateLimit(`account-confirm-daily:${id}`, CONFIRM_DAILY_LIMIT, DAY_MS)).allowed;
}

/** 본인 확인. 통과하면 null. */
export async function confirmMember(
  { passwordHash }: Member,
  request: AccountRequest,
  withdrawal?: { readonly googleMaxAgeMs: number },
): Promise<AccountSecurityError | null> {
  const { googleAuthTime, confirmation } = request;
  const requiresGoogle = confirmation.method === "google" || !hasPassword(passwordHash);
  if ((withdrawal || !requiresGoogle) && !(await consumeConfirmationAttempt(request))) return "CONFIRM_LIMIT";
  if (requiresGoogle) {
    return confirmation.method === "google" && isFreshGoogleAuth(googleAuthTime, Date.now(), withdrawal?.googleMaxAgeMs)
      ? null : "GOOGLE_CONFIRM_REQUIRED";
  }
  return (await bcrypt.compare(confirmation.currentPassword, passwordHash)) ? null : "WRONG_PASSWORD";
}

/**
 * 읽은 값이 그대로일 때만 바꾼다 — 같은 순간의 두 요청 가운데 하나만 성공한다.
 * 저장된 값이 바뀌면 지금 기기를 포함해 이미 되어 있던 로그인이 모두 끝난다(lib/session-stamp.ts).
 */
async function replacePassword(userId: string, member: Member, passwordHash: string): Promise<Result<null>> {
  try {
    const { count } = await writeAsMember({ self: userId }, (tx) =>
      tx.user.updateMany({ where: { id: userId, passwordHash: member.passwordHash }, data: { passwordHash } }));
    return count === 1 ? { ok: true, value: null } : failed("ACCOUNT_CHANGED");
  } catch (error) {
    if (error instanceof MemberWriteError && error.code === "MEMBER_GONE") return failed("NOT_SIGNED_IN");
    throw error;
  }
}

export async function changePassword(request: AccountRequest & { readonly newPassword: string }): Promise<Result<null>> {
  const problem = findPasswordProblem(request.newPassword);
  if (problem) return failed(problem === "short" ? "PASSWORD_SHORT" : "PASSWORD_LONG");
  const member = await findMember(request.userId);
  if (!member) return failed("NOT_SIGNED_IN");
  if (member.email !== request.shownEmail) return failed("ACCOUNT_CHANGED");
  const refusal = await confirmMember(member, request);
  if (refusal) return failed(refusal);
  if (hasPassword(member.passwordHash) && (await bcrypt.compare(request.newPassword, member.passwordHash))) return failed("PASSWORD_SAME");
  return replacePassword(request.userId, member, await bcrypt.hash(request.newPassword, PASSWORD_HASH_COST));
}

/**
 * 모든 기기에서 로그아웃한다.
 * 현재 비밀번호로 확인하면 비밀번호는 그대로 두고, Google로 확인하면 비밀번호 로그인까지 끈다.
 */
export async function revokeSessions(request: AccountRequest): Promise<Result<null>> {
  const member = await findMember(request.userId);
  if (!member) return failed("NOT_SIGNED_IN");
  if (member.email !== request.shownEmail) return failed("ACCOUNT_CHANGED");
  // 비밀번호가 없는 회원은 잃을 로그인 방법이 없으므로 추가 확인 없이 끊을 수 있다.
  if (!hasPassword(member.passwordHash)) return replacePassword(request.userId, member, createLockedPassword());

  const { confirmation } = request;
  // Google 로그인이 받아들여지지 않는 회원의 비밀번호를 끄면 다시 들어올 방법이 없다.
  if (confirmation.method === "google" && !isGoogleAvailable(member)) return failed("GOOGLE_CONFIRM_REQUIRED");
  const refusal = await confirmMember(member, request);
  if (refusal) return failed(refusal);
  return replacePassword(
    request.userId,
    member,
    confirmation.method === "password" ? await bcrypt.hash(confirmation.currentPassword, PASSWORD_HASH_COST) : createLockedPassword(),
  );
}
