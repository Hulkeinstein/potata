import { NextRequest, NextResponse } from 'next/server';
import { paymentReviewAdmin, paymentReviewPrivateHeaders, paymentReviewReauthMethod } from '@/lib/payment-review-api';
import { PaymentReviewInputError, parsePaymentReviewCommand } from '@/lib/payment-review-contract';
import { PaymentReviewServiceError, getPaymentReviewDetail, recordPaymentReview } from '@/lib/payment-review-service';
import { authorizePaymentReviewWrite } from '@/lib/payment-review-auth';
import { AdminReauthRateLimitError } from '@/lib/benefits/admin-reauth';
import { readJsonBody, requestBodyErrorResponse } from '@/lib/request-body';
import { INTERNAL_ERROR_MESSAGE } from '@/lib/api-errors';
import { memberWriteErrorResponse } from '@/lib/member-write';
import { logServerError } from '@/lib/server-log';

type Context = { params: Promise<{ id: string }> };
function failure(error: unknown) {
  const refusal = memberWriteErrorResponse(error);
  if (refusal) {
    refusal.headers.set('Cache-Control', paymentReviewPrivateHeaders['Cache-Control']);
    return refusal;
  }
  if (error instanceof AdminReauthRateLimitError) return NextResponse.json({ success: false, error: '관리자 재인증 시도가 제한되었습니다.' }, { status: 429, headers: { ...paymentReviewPrivateHeaders, 'Retry-After': '300' } });
  if (error instanceof PaymentReviewInputError) return NextResponse.json({ success: false, code: 'INVALID_REVIEW', error: '대조 기록의 상태·사유·버전을 확인해 주세요.' }, { status: 400, headers: paymentReviewPrivateHeaders });
  if (error instanceof PaymentReviewServiceError) return NextResponse.json({ success: false, code: error.code, error: error.message }, { status: error.status, headers: paymentReviewPrivateHeaders });
  logServerError('[payment review] failed', error);
  return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500, headers: paymentReviewPrivateHeaders });
}
export async function GET(request: NextRequest, context: Context) {
  try {
    const gate = await paymentReviewAdmin();
    if (gate.error) return gate.error;
    const { id } = await context.params;
    if (!id || id.length > 128) return NextResponse.json({ success: false, error: 'Invalid payment.' }, { status: 400, headers: paymentReviewPrivateHeaders });
    const data = await getPaymentReviewDetail(id, { eventCursor: request.nextUrl.searchParams.get('eventCursor') ?? undefined, historyCursor: request.nextUrl.searchParams.get('historyCursor') ?? undefined });
    if (!data) return NextResponse.json({ success: false, error: 'Payment not found.' }, { status: 404, headers: paymentReviewPrivateHeaders });
    return NextResponse.json({ success: true, data: { ...data, reauthMethod: await paymentReviewReauthMethod(gate.actorId) } }, { headers: paymentReviewPrivateHeaders });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest, context: Context) {
  try {
    const gate = await paymentReviewAdmin();
    if (gate.error) return gate.error;
    const { id } = await context.params;
    const parsed = await readJsonBody<unknown>(request);
    if (!parsed.ok) return requestBodyErrorResponse(parsed.error);
    if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) return NextResponse.json({ success: false, error: 'Invalid review.' }, { status: 400, headers: paymentReviewPrivateHeaders });
    const raw = parsed.value as Record<string, unknown>;
    const command = parsePaymentReviewCommand({ ...raw, attemptId: id });
    const password = typeof raw.reauthPassword === 'string' ? raw.reauthPassword : undefined;
    if (!await authorizePaymentReviewWrite(gate.actorId, request, password)) return NextResponse.json({ success: false, error: '관리자 재인증이 필요합니다.' }, { status: 403, headers: paymentReviewPrivateHeaders });
    const data = await recordPaymentReview(gate.actorId, command);
    return NextResponse.json({ success: true, data }, { headers: paymentReviewPrivateHeaders });
  } catch (error) { return failure(error); }
}
