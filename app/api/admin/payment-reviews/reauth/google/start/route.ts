import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { isAdmin } from '@/lib/admin';
import { memberWriteErrorResponse } from '@/lib/member-write';
import { startGoogleStepUp } from '@/lib/benefits/admin-step-up';
import { PAYMENT_REVIEW_SCOPE, PAYMENT_REVIEW_STEP_UP_COOKIE, PAYMENT_REVIEW_STEP_UP_TTL_SECONDS } from '@/lib/payment-review-auth';
import { logServerError } from '@/lib/server-log';

export async function POST() {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!isAdmin(session.user.email)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    const token = await startGoogleStepUp(session.user.id, PAYMENT_REVIEW_SCOPE);
    const response = NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'private, no-store' } });
    response.cookies.set(PAYMENT_REVIEW_STEP_UP_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/admin/payment-reviews', maxAge: PAYMENT_REVIEW_STEP_UP_TTL_SECONDS });
    return response;
  } catch (error) {
    const refusal = memberWriteErrorResponse(error);
    if (refusal) return refusal;
    logServerError('[payment review reauth start] failed', error);
    return NextResponse.json({ success: false, error: 'Unable to start verification.' }, { status: 500 });
  }
}
