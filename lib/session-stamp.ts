import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 로그인할 때의 회원 상태를 나타내는 값. 저장된 비밀번호 값이 바뀌면 달라지므로,
 * 로그인을 확인할 때마다 현재 값과 비교해 예전 로그인을 구분한다.
 */
export function sessionStamp(userId: string, passwordHash: string | null): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Missing auth secret");
  return createHmac("sha256", secret).update(`session-stamp:v1:${userId}:${passwordHash ?? ""}`).digest("hex");
}

/** 길이가 다르면 timingSafeEqual이 던지므로 먼저 거른다. */
export function isSameSessionStamp(value: unknown, expected: string): boolean {
  if (typeof value !== "string") return false;
  const actual = Buffer.from(value);
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}
