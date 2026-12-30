import { canPlaceOrders, commerceSchemaReady, legacyOrderSelect } from "@/lib/commerce-schema";
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { INTERNAL_ERROR_MESSAGE } from '@/lib/api-errors';
import { readJsonBody, requestBodyErrorResponse } from '@/lib/request-body';
import { normalizeOrderInput, OrderInputError } from '@/lib/order-contract';
import { assertOrderAllowed, createReservedOrder, hasOrderForKey, isClosedOrder, OrderServiceError } from '@/lib/order-service';
import { limitActivity } from '@/lib/activity-limit';
import { requireCompletedProfile } from '@/lib/onboarding-gate';
import { logServerError } from '@/lib/server-log';
import type { CreateOrderRequest } from '@/types';

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!canPlaceOrders()) return NextResponse.json({ success: false, code: 'COMMERCE_UNAVAILABLE', error: '현재 주문을 준비 중입니다. 잠시 후 다시 확인해 주세요.' }, { status: 503 });
    const profileBlock = await requireCompletedProfile(session.user.id);
    if (profileBlock) return profileBlock;
    const body = await readJsonBody<unknown>(req);
    if (!body.ok) return requestBodyErrorResponse(body.error);
    const userId = session.user.id;
    // 다른 탭에서 회원이 바뀌었을 수 있어 화면의 회원과 로그인한 회원이 같은지 확인한다.
    const ownerId = (body.value as Partial<CreateOrderRequest> | null)?.ownerId;
    if (ownerId !== undefined && ownerId !== userId) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const input = normalizeOrderInput(body.value);
    if (await hasOrderForKey(userId, input.idempotencyKey)) {
      const limited = await limitActivity('orderResend', userId);
      if (limited) return limited;
    } else {
      const limited = await limitActivity('order', userId);
      if (limited) return limited;
      // 안내와 하루 횟수를 위한 확인이다. 실제 한도는 createReservedOrder가 잠금 안에서 다시 확인한다.
      const refusal: unknown = await assertOrderAllowed(userId, input).then(() => limitActivity('orderDaily', userId), (error: unknown) => error);
      // 확인하는 사이 같은 주문이 저장됐으면 거절하지 않고 그 주문을 돌려준다.
      if (refusal && !(await hasOrderForKey(userId, input.idempotencyKey))) {
        if (refusal instanceof NextResponse) return refusal;
        throw refusal;
      }
    }
    const data = await createReservedOrder(userId, input);
    if (isClosedOrder(data)) return NextResponse.json({ success: false, code: 'ORDER_CLOSED', error: '이미 취소되었거나 예약이 만료된 주문입니다.', orderIds: [data.id] }, { status: 409 });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof OrderInputError) return NextResponse.json({ success: false, code: 'INVALID_ORDER', error: error.message }, { status: 400 });
    if (error instanceof OrderServiceError) return NextResponse.json({ success: false, code: error.code, error: error.message, ...(error.orderIds ? { orderIds: error.orderIds } : {}) }, { status: error.status });
    logServerError('[orders POST] failed', error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const orders = await prisma.order.findMany({ where: { userId: session.user.id }, orderBy: { createdAt: 'desc' }, ...(!commerceSchemaReady() ? { select: legacyOrderSelect } : {}) });
    return NextResponse.json({ success: true, data: orders });
  } catch (error) {
    logServerError('[orders GET] failed', error);
    return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
  }
}
