// Shared authentication limits. This module must remain safe for browser imports.
export const MIN_PASSWORD_LENGTH = 8;
export const VERIFICATION_CODE_LENGTH = 6;
export const VERIFICATION_EXPIRY_MS = 10 * 60 * 1000;
export const MAX_VERIFICATION_ATTEMPTS = 5;
