import { NextRequest, NextResponse } from 'next/server';
import { paymentReviewAdmin, paymentReviewPrivateHeaders, paymentReviewReauthMethod } from '@/lib/payment-review-api';
import { parsePaymentReviewQuery } from '@/lib/payment-review-contract';
import { listPaymentReviews } from '@/lib/payment-review-service';
import { INTERNAL_ERROR_MESSAGE } from '@/lib/api-errors';
import { logServerError } from '@/lib/server-log';

export async function GET(request: NextRequest) {
  try {
    const gate = await paymentReviewAdmin();
    if (gate.error) return gate.error;
    const data = await listPaymentReviews(parsePaymentReviewQuery(request.nextUrl.searchParams));
    return NextResponse.json({ success: true, data: { ...data, reauthMethod: await paymentReviewReauthMethod(gate.actorId) } }, { headers: paymentReviewPrivateHeaders });
  } catch (error) {
    logServerError('[payment reviews list] failed', error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500, headers: paymentReviewPrivateHeaders });
  }
}
