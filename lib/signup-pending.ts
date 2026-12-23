import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { VERIFICATION_EXPIRY_MS } from "@/lib/auth-constants";

export const SIGNUP_PENDING_COOKIE = "potata_signup_pending";
/** 가입을 시작한 뒤 번호를 다시 받을 수 있는 시간 */
export const SIGNUP_PENDING_TTL_MS = 60 * 60 * 1000;

function sign(id: string): Buffer {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("가입 대기 표식에는 AUTH_SECRET(또는 NEXTAUTH_SECRET)이 필요합니다");
  return createHmac("sha256", secret).update(`signup-pending:${id}`).digest();
}

/** 가입을 시작한 브라우저가 자기 대기 기록만 이어서 처리하도록 서명한 표식을 만든다. */
export function createSignupPendingToken(id: string): string {
  return `${id}.${sign(id).toString("hex")}`;
}

export function readSignupPendingId(token: string | undefined): string | null {
  const [, id, signature] = /^([\w-]+)\.([0-9a-f]{64})$/.exec(token ?? "") ?? [];
  if (!id || !signature) return null;
  return timingSafeEqual(Buffer.from(signature, "hex"), sign(id)) ? id : null;
}

/** 저장과 삭제가 같은 cookie를 가리키도록 옵션을 한 곳에서 만든다. */
export function signupPendingCookieOptions(action: "set" | "clear") {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth",
    // 마지막에 받은 번호의 유효 시간까지 표식이 남아 있어야 한다.
    maxAge: action === "clear" ? 0 : (SIGNUP_PENDING_TTL_MS + VERIFICATION_EXPIRY_MS) / 1000,
  } as const;
}
