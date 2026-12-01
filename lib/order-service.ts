import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { calculateOrderTotals } from '@/lib/shipping';
import { findPurchasableVariant, getVariantLabel } from '@/lib/product-variants';
import type { OrderItemSnapshot } from '@/types';
import type { NormalizedOrderInput } from './order-contract';

export class OrderServiceError extends Error {
  constructor(message: string, readonly status = 409, readonly code = 'ORDER_CONFLICT') { super(message); }
}
const errorCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? error.code : undefined;
async function serializable<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try { return await prisma.$transaction(operation, { isolationLevel: 'Serializable' }); }
    catch (error) {
      if (errorCode(error) !== 'P2034' || attempt === 3) throw error;
    }
  }
  throw new OrderServiceError('Please retry your request.', 409, 'ORDER_RETRY');
}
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
export async function createReservedOrder(userId: string, input: NormalizedOrderInput) {
  const hash = orderRequestHash(input);
  try {
    return await serializable(async (tx) => {
      const existing = await tx.order.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } } });
      if (existing) return replay(existing, hash);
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
        const reserved = await tx.productVariant.updateMany({ where: { id: variant.id, stock: { gte: line.quantity }, isManuallySoldOut: false }, data: { stock: { decrement: line.quantity } } });
        if (reserved.count !== 1) throw new OrderServiceError('Insufficient inventory.', 409, 'INVENTORY_UNAVAILABLE');
        snapshots.push({ productId: product.id, name: product.name, brand: product.brand, price: product.price, imageUrl: product.imageUrl, size: line.size, color: line.color, quantity: line.quantity });
        reservations.push({ variantId: variant.id, quantity: line.quantity });
      }
      const subtotal = snapshots.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const { shipping, total } = calculateOrderTotals(subtotal);
      return tx.order.create({ data: { userId, items: snapshots as unknown as Prisma.InputJsonValue,
        shippingAddress: input.shippingAddress as unknown as Prisma.InputJsonValue, currency: 'AED', subtotal, shipping, total,
        status: 'PENDING', idempotencyKey: input.idempotencyKey, requestHash: hash, reservationStatus: 'ACTIVE',
        reservationExpiresAt: new Date(Date.now() + ttl * 60_000), reservations: { create: reservations } } });
    });
  } catch (error) {
    // A concurrent request may have committed the same key while this transaction rolled back.
    if (errorCode(error) === 'P2002' || errorCode(error) === 'P2034') {
      const existing = await prisma.order.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } } });
      if (existing) return replay(existing, hash);
      throw new OrderServiceError('Please retry the same request.', 409, 'ORDER_RETRY');
    }
    throw error;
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
  for (const line of [...order.reservations].sort((a, b) => a.variantId < b.variantId ? -1 : 1)) {
    await tx.productVariant.update({ where: { id: line.variantId }, data: { stock: { increment: line.quantity } } });
  }
  const updated = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
  return { order: updated, released: true };
}
export async function cancelReservedOrder(userId: string, orderId: string) {
  return (await serializable(tx => releaseInTransaction(tx, orderId, userId, 'CANCELLED', new Date()))).order;
}
export async function expireOrderReservations(now = new Date()) {
  const orders = await prisma.order.findMany({ where: { status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: { lte: now } }, orderBy: [{ reservationExpiresAt: 'asc' }, { id: 'asc' }], take: 50, select: { id: true } });
  let released = 0;
  for (const order of orders) {
    const result = await serializable(tx => releaseInTransaction(tx, order.id, undefined, 'EXPIRED', now));
    if (result.released) released++;
  }
  return { processed: orders.length, released, batchLimit: 50 };
}
