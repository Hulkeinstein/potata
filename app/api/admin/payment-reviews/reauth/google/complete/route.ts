import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { isAdmin } from '@/lib/admin';
import { verifyGoogleStepUp } from '@/lib/benefits/admin-step-up';
import { isFreshGoogleAuth } from '@/lib/benefits/google-reauth';
import { PAYMENT_REVIEW_SCOPE, paymentReviewProof } from '@/lib/payment-review-auth';
import { logServerError } from '@/lib/server-log';

export async function GET(request: Request) {
  const failed = NextResponse.redirect(new URL('/admin/payments?stepUp=failed', request.url));
  failed.headers.set('Cache-Control', 'private, no-store');
  try {
    const session = await auth();
    if (!session?.user?.id || !isAdmin(session.user.email) || !isFreshGoogleAuth(session.googleAuthTime, Date.now())) return failed;
    const token = paymentReviewProof(request);
    if (!token || !(await verifyGoogleStepUp(session.user.id, token, PAYMENT_REVIEW_SCOPE))) return failed;
    const done = NextResponse.redirect(new URL('/admin/payments?stepUp=done', request.url));
    done.headers.set('Cache-Control', 'private, no-store');
    return done;
  } catch (error) {
    logServerError('[payment review reauth complete] failed', error);
    return failed;
  }
}
