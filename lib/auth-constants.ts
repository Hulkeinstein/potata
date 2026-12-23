// Shared authentication limits. This module must remain safe for browser imports.
export const MIN_PASSWORD_LENGTH = 8;
export const VERIFICATION_CODE_LENGTH = 8;
export const VERIFICATION_EXPIRY_MS = 10 * 60 * 1000;
export const MAX_VERIFICATION_ATTEMPTS = 5;
/** 이름을 받기 전 계정의 표시 이름. 이메일은 공개 이름으로 쓰지 않는다. */
export const DEFAULT_MEMBER_NAME = "New member";
