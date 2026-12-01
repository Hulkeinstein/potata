import 'server-only';
import { consumeGoogleStepUp } from '@/lib/benefits/admin-step-up';
import { verifyAdminReauth } from '@/lib/benefits/admin-reauth';

export const PAYMENT_REVIEW_SCOPE = 'PAYMENT_REVIEW_WRITE';
export const PAYMENT_REVIEW_STEP_UP_COOKIE = 'potata_payment_review_stepup';
export const PAYMENT_REVIEW_STEP_UP_TTL_SECONDS = 5 * 60;

export function paymentReviewProof(request: Request): string | null {
  const raw = request.headers.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${PAYMENT_REVIEW_STEP_UP_COOKIE}=`))?.slice(PAYMENT_REVIEW_STEP_UP_COOKIE.length + 1);
  if (!raw || raw.length > 512) return null;
  try {
    const token = decodeURIComponent(raw);
    return token && !/[\u0000-\u0020\u007f]/.test(token) ? token : null;
  } catch { return null; }
}

// The caller must first authenticate and enforce the administrator allowlist.
// Proofs are single-use, actor-bound, and scoped separately from benefits writes.
export async function authorizePaymentReviewWrite(userId: string, request: Request, reauthPassword?: string): Promise<boolean> {
  if (reauthPassword !== undefined) return verifyAdminReauth(userId, reauthPassword);
  const token = paymentReviewProof(request);
  return token ? consumeGoogleStepUp(userId, token, PAYMENT_REVIEW_SCOPE) : false;
}
