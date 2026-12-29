import "server-only";
import { randomBytes } from "node:crypto";

const LOCKED_PREFIX = "!"; // bcrypt hash는 "$"로 시작하므로 겹치지 않는다.

/** 비밀번호로 로그인할 수 있는 값인가. 잠금 값은 저장돼 있어도 비밀번호가 아니다. */
export function hasPassword(value: string | null | undefined): value is string {
  return Boolean(value) && !value!.startsWith(LOCKED_PREFIX);
}

/** 비밀번호 로그인을 끈 상태로 저장하는 값. 저장할 때마다 달라진다. */
export function createLockedPassword(): string {
  return `${LOCKED_PREFIX}${randomBytes(16).toString("base64url")}`;
}

/** 비밀번호를 저장할 때 쓰는 bcrypt 비용. */
export const PASSWORD_HASH_COST = 10;
