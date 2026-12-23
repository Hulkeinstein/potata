import { randomInt } from "node:crypto";
import { VERIFICATION_CODE_LENGTH } from "./auth-constants";

// 순수 정규화 유틸은 lib/normalize로 분리(Edge 런타임 안전) — 하위호환 위해 재노출
export { EMAIL_REGEX, normalizeEmail, normalizeName, isValidEmail } from "./normalize";

// Server-side callers may keep importing the shared limits from this module.
export { MIN_PASSWORD_LENGTH, VERIFICATION_CODE_LENGTH, VERIFICATION_EXPIRY_MS, MAX_VERIFICATION_ATTEMPTS } from "./auth-constants";

export function generateVerificationCode(): string {
  return randomInt(10 ** (VERIFICATION_CODE_LENGTH - 1), 10 ** VERIFICATION_CODE_LENGTH).toString();
}
