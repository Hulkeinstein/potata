import { normalizeEmail } from "@/lib/normalize";
import { clearSharedRateLimit, consumeSharedRateLimit } from "@/lib/rate-limit";

export const LINK_LIFETIME_SECONDS = 30 * 60;
const EMAIL_LIMIT = 2;
// 한도를 다 써도 마지막 링크를 쓸 수 있도록 수명에 맞추고, 저장된 값이 바뀌어 링크가 끝나면 횟수도 비운다.
const EMAIL_WINDOW_MS = LINK_LIFETIME_SECONDS * 1000;
const emailKey = (email: string) => `password-reset-email:${normalizeEmail(email)}`;

export async function consumeResetEmailLimit(email: string): Promise<boolean> {
  return (await consumeSharedRateLimit(emailKey(email), EMAIL_LIMIT, EMAIL_WINDOW_MS)).allowed;
}

export function clearResetEmailLimit(email: string): Promise<void> {
  return clearSharedRateLimit(emailKey(email));
}
