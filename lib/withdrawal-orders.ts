import { Prisma } from '@prisma/client';
import { commerceSchemaReady, legacyOrderSelect } from '@/lib/commerce-schema';
import { OrderServiceError, releaseInTransaction } from '@/lib/order-service';

const blocked = { ok: false, reason: 'ORDER_IN_PROGRESS' } as const;
const settled = { ok: true } as const;
const orderSelect = {
  id: true, status: true, reservationStatus: true,
  reservations: { select: { variantId: true } },
  paymentAttempt: { select: {
    status: true, reviewStatus: true, reviewReason: true,
    events: { where: { result: { in: ['REVIEW', 'REJECTED'] } }, select: { id: true }, take: 1 },
  } },
} satisfies Prisma.OrderSelect;

function blocksWithdrawal(order: Prisma.OrderGetPayload<{ select: typeof orderSelect }>): boolean {
  const attempt = order.paymentAttempt;
  if (!attempt) {
    return order.status === 'PENDING' && order.reservationStatus !== 'ACTIVE' && order.reservationStatus !== 'NONE';
  }
  // 정상 결제도 기본값이 OPEN이므로 검토 사유나 이벤트가 있는지 함께 본다.
  if (attempt.reviewStatus !== 'REVIEWED' && (attempt.reviewReason !== null || attempt.events.length > 0)) return true;
  if (attempt.status === 'SUCCEEDED') return order.status !== 'PAID';
  if (attempt.status === 'FAILED' || attempt.status === 'CANCELLED') return order.status !== 'CANCELLED';
  return true;
}

export async function settleOrdersForWithdrawal(tx: Prisma.TransactionClient, userId: string, now: Date) {
  if (!commerceSchemaReady()) {
    const orders = await tx.order.findMany({ where: { userId }, select: legacyOrderSelect });
    return orders.some(order => order.status === 'PENDING') ? blocked : settled;
  }

  // 만료나 결제 처리를 기다리는 동안 확정된 변경은 잠금 뒤의 문장에서 읽는다.
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "userId" = ${userId} ORDER BY "id" FOR UPDATE`;
  await tx.$queryRaw`
    SELECT "id" FROM "PaymentAttempt"
    WHERE "orderId" IN (SELECT "id" FROM "Order" WHERE "userId" = ${userId})
    ORDER BY "id" FOR UPDATE
  `;
  const orders = await tx.order.findMany({ where: { userId }, orderBy: { id: 'asc' }, select: orderSelect });
  if (orders.some(blocksWithdrawal)) return blocked;

  const pending = orders.filter(order => order.status === 'PENDING');
  // 주문별로 잠그면 다른 주문의 취소와 옵션 잠금 순서가 뒤집힐 수 있다.
  const variantIds = new Set(pending.flatMap(order =>
    order.reservationStatus === 'ACTIVE' ? order.reservations.map(line => line.variantId) : []));
  if (variantIds.size) {
    await tx.$queryRaw`SELECT "id" FROM "ProductVariant" WHERE "id" IN (${Prisma.join([...variantIds].sort())}) ORDER BY "id" FOR UPDATE`;
  }
  for (const order of pending) {
    if (order.reservationStatus === 'ACTIVE') {
      await releaseInTransaction(tx, order.id, userId, 'CANCELLED', now);
    } else {
      const cancelled = await tx.order.updateMany({
        where: { id: order.id, userId, status: 'PENDING', reservationStatus: 'NONE', paymentAttempt: null },
        data: { status: 'CANCELLED' },
      });
      if (cancelled.count !== 1) throw new OrderServiceError('Please retry the same request.', 409, 'ORDER_RETRY');
    }
  }
  return settled;
}
