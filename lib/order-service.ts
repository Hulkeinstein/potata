import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { isWriteConflict, lockMembers, MemberWriteError } from '@/lib/member-write';
import { calculateOrderTotals } from '@/lib/shipping';
import { findPurchasableVariant, getVariantLabel } from '@/lib/product-variants';
import type { OrderItemSnapshot } from '@/types';
import { findQuantityProblem, MAX_OPEN_ORDERS, type NormalizedOrderInput } from './order-contract';

export class OrderServiceError extends Error {
  constructor(message: string, readonly status = 409, readonly code = 'ORDER_CONFLICT', readonly orderIds?: readonly string[]) { super(message); }
}
const errorCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? error.code : undefined;
async function transact<T>(isolationLevel: 'Serializable' | 'ReadCommitted', operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try { return await prisma.$transaction(operation, { isolationLevel }); }
    catch (error) {
      if (error instanceof MemberWriteError) throw new OrderServiceError(error.message, error.status, error.code);
      if (!isWriteConflict(error)) throw error;
    }
  }
  throw new OrderServiceError('Please retry your request.', 409, 'ORDER_RETRY');
}
const byVariantId = (a: { variantId: string }, b: { variantId: string }) => a.variantId < b.variantId ? -1 : 1;
export function getReservationTtlMinutes(): number {
  const raw = process.env.ORDER_RESERVATION_TTL_MINUTES;
  if (!raw || !/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 1440) {
    throw new OrderServiceError('Ordering is not configured.', 503, 'COMMERCE_UNAVAILABLE');
  }
  return Number(raw);
}
export function orderRequestHash(input: NormalizedOrderInput): string {
  return createHash('sha256').update(JSON.stringify({ items: input.items, shippingAddress: input.shippingAddress })).digest('hex');
}
function replay<T extends { requestHash: string | null }>(order: T, hash: string): T {
  if (order.requestHash !== hash) throw new OrderServiceError('This request key belongs to a different order.', 409, 'IDEMPOTENCY_CONFLICT');
  return order;
}
const byKey = (userId: string, idempotencyKey: string) => ({ userId_idempotencyKey: { userId, idempotencyKey } });
export async function hasOrderForKey(userId: string, idempotencyKey: string): Promise<boolean> {
  return (await prisma.order.findUnique({ where: byKey(userId, idempotencyKey), select: { id: true } })) !== null;
}
/** 취소됐거나 예약이 만료돼 더 진행할 수 없는 주문. 만료 작업이 아직 풀지 않은 주문도 포함한다. */
export function isClosedOrder(order: { status: string; reservationStatus: string; reservationExpiresAt: Date | null }, now = new Date()): boolean {
  if (order.status === 'CANCELLED') return true;
  return order.status === 'PENDING' && order.reservationStatus === 'ACTIVE' && order.reservationExpiresAt !== null && order.reservationExpiresAt <= now;
}
/** 결제 대기 주문 수와 수량은 판매 정책을 따른다. 만료됐지만 풀리지 않은 예약도 재고를 잡고 있으므로 함께 센다. */
export async function assertOrderAllowed(userId: string, input: NormalizedOrderInput, db: Pick<Prisma.TransactionClient, 'order'> = prisma): Promise<void> {
  if (findQuantityProblem(input.items)) throw new OrderServiceError('Order quantity exceeds the limit.', 400, 'ORDER_QUANTITY_LIMIT');
  getReservationTtlMinutes();
  const open = await db.order.findMany({
    where: { userId, status: 'PENDING', reservationStatus: 'ACTIVE' }, orderBy: { createdAt: 'asc' },
    select: { id: true, reservations: { select: { quantity: true, variant: { select: { productId: true, size: true, color: true } } } } },
  });
  const held = open.flatMap(order => order.reservations.map(({ quantity, variant }) => ({ ...variant, quantity })));
  if (open.length >= MAX_OPEN_ORDERS || findQuantityProblem([...held, ...input.items])) {
    throw new OrderServiceError('Unpaid orders reached the limit.', 409, 'OPEN_ORDER_LIMIT', open.map(order => order.id));
  }
}
export async function createReservedOrder(userId: string, input: NormalizedOrderInput) {
  const hash = orderRequestHash(input);
  try {
    return await transact('ReadCommitted', async (tx) => {
      await lockMembers(tx, { self: userId });
      const existing = await tx.order.findUnique({ where: byKey(userId, input.idempotencyKey) });
      if (existing) return replay(existing, hash);
      await assertOrderAllowed(userId, input, tx);
      const ttl = getReservationTtlMinutes();
      const products = await tx.product.findMany({ where: { id: { in: input.items.map(line => line.productId) }, isActive: true }, include: { variants: true } });
      const productById = new Map(products.map(product => [product.id, product]));
      const snapshots: OrderItemSnapshot[] = [];
      const reservations: { variantId: string; quantity: number }[] = [];
      for (const line of input.items) {
        const product = productById.get(line.productId);
        if (!product) throw new OrderServiceError('Product is unavailable.', 400, 'PRODUCT_UNAVAILABLE');
        const variant = findPurchasableVariant(product.variants, line);
        if (!variant) throw new OrderServiceError(`${getVariantLabel(line)} is unavailable.`, 409, 'INVENTORY_UNAVAILABLE');
        snapshots.push({ productId: product.id, name: product.name, brand: product.brand, price: product.price, imageUrl: product.imageUrl, size: line.size, color: line.color, quantity: line.quantity });
        reservations.push({ variantId: variant.id, quantity: line.quantity });
      }
      // 취소의 재고 반환과 같은 순서로 잠가 교착을 피한다.
      for (const { variantId, quantity } of reservations.sort(byVariantId)) {
        const reserved = await tx.productVariant.updateMany({ where: { id: variantId, stock: { gte: quantity }, isManuallySoldOut: false }, data: { stock: { decrement: quantity } } });
        if (reserved.count !== 1) throw new OrderServiceError('Insufficient inventory.', 409, 'INVENTORY_UNAVAILABLE');
      }
      const subtotal = snapshots.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const { shipping, total } = calculateOrderTotals(subtotal);
      return tx.order.create({ data: { userId, items: snapshots as unknown as Prisma.InputJsonValue,
        shippingAddress: input.shippingAddress as unknown as Prisma.InputJsonValue, currency: 'AED', subtotal, shipping, total,
        status: 'PENDING', idempotencyKey: input.idempotencyKey, requestHash: hash, reservationStatus: 'ACTIVE',
        reservationExpiresAt: new Date(Date.now() + ttl * 60_000), reservations: { create: reservations } } });
    });
  } catch (error) {
    if (errorCode(error) !== 'P2002') throw error;
    // 충돌로 잠금이 풀린 사이에 탈퇴했을 수 있다.
    return transact('ReadCommitted', async tx => {
      await lockMembers(tx, { self: userId });
      const existing = await tx.order.findUnique({ where: byKey(userId, input.idempotencyKey) });
      if (existing) return replay(existing, hash);
      throw new OrderServiceError('Please retry the same request.', 409, 'ORDER_RETRY');
    });
  }
}

export async function releaseInTransaction(tx: Prisma.TransactionClient, orderId: string, userId: string | undefined, reason: 'CANCELLED' | 'EXPIRED', now: Date) {
  const order = await tx.order.findFirst({ where: { id: orderId, ...(userId ? { userId } : {}) }, include: { reservations: true } });
  if (!order) throw new OrderServiceError('Order not found.', 404, 'ORDER_NOT_FOUND');
  if (order.reservationStatus === 'RELEASED' && order.status === 'CANCELLED') return { order, released: false };
  if (order.status !== 'PENDING' || order.reservationStatus !== 'ACTIVE') {
    if (reason === 'EXPIRED') return { order, released: false };
    throw new OrderServiceError('This order cannot be cancelled.', 409, 'ORDER_NOT_CANCELLABLE');
  }
  if (reason === 'EXPIRED' && (!order.reservationExpiresAt || order.reservationExpiresAt > now)) return { order, released: false };
  const releaseReason = order.reservationExpiresAt && order.reservationExpiresAt <= now ? 'EXPIRED' : reason;
  const claimed = await tx.order.updateMany({ where: { id: order.id, status: 'PENDING', reservationStatus: 'ACTIVE' }, data: { status: 'CANCELLED', reservationStatus: 'RELEASED', reservationReleasedAt: now, reservationReleaseReason: releaseReason } });
  if (claimed.count !== 1) throw new OrderServiceError('Please retry the same request.', 409, 'ORDER_RETRY');
  // Invalidate administrative snapshots when cancellation/expiry changes the order.
  await tx.paymentAttempt.updateMany({ where: { orderId: order.id }, data: { reviewRevision: { increment: 1 }, reviewStatus: 'OPEN' } });
  // Claim and increments share one transaction. Any failed increment rolls the claim back.
  for (const line of [...order.reservations].sort(byVariantId)) {
    await tx.productVariant.update({ where: { id: line.variantId }, data: { stock: { increment: line.quantity } } });
  }
  const updated = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
  return { order: updated, released: true };
}
export async function cancelReservedOrder(userId: string, orderId: string) {
  return (await transact('Serializable', async tx => {
    await lockMembers(tx, { self: userId });
    return releaseInTransaction(tx, orderId, userId, 'CANCELLED', new Date());
  })).order;
}
export async function expireOrderReservations(now = new Date()) {
  const orders = await prisma.order.findMany({ where: { status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: { lte: now } }, orderBy: [{ reservationExpiresAt: 'asc' }, { id: 'asc' }], take: 50, select: { id: true } });
  let released = 0;
  for (const order of orders) {
    const result = await transact('Serializable', tx => releaseInTransaction(tx, order.id, undefined, 'EXPIRED', now));
    if (result.released) released++;
  }
  return { processed: orders.length, released, batchLimit: 50 };
}
