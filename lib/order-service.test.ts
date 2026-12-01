import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ transaction: vi.fn(), orderUnique: vi.fn(), outsideUnique: vi.fn(), orderFirst: vi.fn(), orderCreate: vi.fn(), orderClaim: vi.fn(), orderFinal: vi.fn(), findExpired: vi.fn(), products: vi.fn(), decrement: vi.fn(), increment: vi.fn(), paymentRevision: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { $transaction: mocks.transaction, order: { findUnique: mocks.outsideUnique, findMany: mocks.findExpired } } }));
import { createReservedOrder, cancelReservedOrder, expireOrderReservations, getReservationTtlMinutes, orderRequestHash, OrderServiceError } from './order-service';
import { normalizeOrderInput } from './order-contract';
const input = normalizeOrderInput({ items: [{ productId: 'p1', quantity: 2 }], idempotencyKey: 'request-key-123456', shippingAddress: { recipientName: 'QA User', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'Test building 123' } });
const product = { id: 'p1', name: 'Jacket', brand: 'QA', price: 250, imageUrl: '/image.jpg', isActive: true, variants: [{ id: 'v1', size: '', color: '', stock: 2, isManuallySoldOut: false }] };
const tx = { paymentAttempt: { updateMany: mocks.paymentRevision }, order: { findUnique: mocks.orderUnique, findFirst: mocks.orderFirst, create: mocks.orderCreate, updateMany: mocks.orderClaim, findUniqueOrThrow: mocks.orderFinal }, product: { findMany: mocks.products }, productVariant: { updateMany: mocks.decrement, update: mocks.increment } };
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv('ORDER_RESERVATION_TTL_MINUTES', '15');
  mocks.transaction.mockImplementation(operation => operation(tx));
  mocks.orderUnique.mockResolvedValue(null); mocks.products.mockResolvedValue([product]); mocks.decrement.mockResolvedValue({ count: 1 }); mocks.orderCreate.mockImplementation(({ data }) => Promise.resolve({ id: 'o1', ...data }));
  mocks.orderClaim.mockResolvedValue({ count: 1 }); mocks.orderFinal.mockResolvedValue({ id: 'o1', status: 'CANCELLED', reservationStatus: 'RELEASED' });
});
afterEach(() => vi.unstubAllEnvs());
describe('reservation creation and replay', () => {
  it.each([undefined, '', '0', '1441', '1.5', '15x', '-1'])('requires explicit bounded TTL %s', value => {
    vi.stubEnv('ORDER_RESERVATION_TTL_MINUTES', value);
    expect(() => getReservationTtlMinutes()).toThrow(OrderServiceError);
  });
  it('creates address/price snapshots and reservation atomically', async () => {
    const start = Date.now(); const order = await createReservedOrder('u1', input);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(mocks.decrement).toHaveBeenCalledWith({ where: { id: 'v1', stock: { gte: 2 }, isManuallySoldOut: false }, data: { stock: { decrement: 2 } } });
    expect(order).toMatchObject({ userId: 'u1', subtotal: 500, shipping: 0, total: 500, currency: 'AED', status: 'PENDING', reservationStatus: 'ACTIVE', shippingAddress: input.shippingAddress, reservations: { create: [{ variantId: 'v1', quantity: 2 }] } });
    expect(order.reservationExpiresAt!.getTime()).toBeGreaterThanOrEqual(start + 15 * 60_000);
  });
  it('replays same payload without stock mutation or requiring current TTL', async () => {
    vi.stubEnv('ORDER_RESERVATION_TTL_MINUTES', undefined);
    const existing = { id: 'o1', requestHash: orderRequestHash(input), status: 'CANCELLED' };
    mocks.orderUnique.mockResolvedValue(existing);
    expect(await createReservedOrder('u1', input)).toEqual(existing);
    expect(mocks.products).not.toHaveBeenCalled(); expect(mocks.decrement).not.toHaveBeenCalled();
  });
  it.each([null, 'different-hash'])('rejects legacy or mismatched replay %s', async requestHash => {
    mocks.orderUnique.mockResolvedValue({ id: 'o1', requestHash });
    await expect(createReservedOrder('u1', input)).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });
    expect(mocks.decrement).not.toHaveBeenCalled();
  });
  it('recovers concurrent unique collisions by owned key and hash', async () => {
    mocks.transaction.mockRejectedValue({ code: 'P2002' });
    mocks.outsideUnique.mockResolvedValue({ id: 'winner', requestHash: orderRequestHash(input) });
    expect(await createReservedOrder('u1', input)).toMatchObject({ id: 'winner' });
    expect(mocks.outsideUnique).toHaveBeenCalledWith({ where: { userId_idempotencyKey: { userId: 'u1', idempotencyKey: input.idempotencyKey } } });
  });
  it('retries serialization failure with the original payload', async () => {
    mocks.transaction.mockRejectedValueOnce({ code: 'P2034' }).mockImplementation(operation => operation(tx));
    expect(await createReservedOrder('u1', input)).toMatchObject({ id: 'o1' });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
  });
  it('returns bounded retry response on exhausted serialization conflicts', async () => {
    mocks.transaction.mockRejectedValue({ code: 'P2034' }); mocks.outsideUnique.mockResolvedValue(null);
    await expect(createReservedOrder('u1', input)).rejects.toMatchObject({ code: 'ORDER_RETRY' });
    expect(mocks.transaction).toHaveBeenCalledTimes(4);
  });
  it('never creates an order when inventory conditional update fails', async () => {
    mocks.decrement.mockResolvedValue({ count: 0 });
    await expect(createReservedOrder('u1', input)).rejects.toMatchObject({ code: 'INVENTORY_UNAVAILABLE' });
    expect(mocks.orderCreate).not.toHaveBeenCalled();
  });
});
const active = { id: 'o1', userId: 'u1', status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: new Date(Date.now() + 60_000), reservations: [{ variantId: 'v1', quantity: 2 }] };
describe('reservation release', () => {
  it('claims owned pending reservation before incrementing stock', async () => {
    mocks.orderFirst.mockResolvedValue(active);
    await cancelReservedOrder('u1', 'o1');
    expect(mocks.orderFirst).toHaveBeenCalledWith({ where: { id: 'o1', userId: 'u1' }, include: { reservations: true } });
    expect(mocks.orderClaim).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'o1', status: 'PENDING', reservationStatus: 'ACTIVE' }, data: expect.objectContaining({ status: 'CANCELLED', reservationStatus: 'RELEASED', reservationReleaseReason: 'CANCELLED' }) }));
    expect(mocks.increment).toHaveBeenCalledWith({ where: { id: 'v1' }, data: { stock: { increment: 2 } } });
  });
  it('does not return stock twice on repeated cancellation', async () => {
    mocks.orderFirst.mockResolvedValue({ ...active, status: 'CANCELLED', reservationStatus: 'RELEASED' });
    await cancelReservedOrder('u1', 'o1');
    expect(mocks.orderClaim).not.toHaveBeenCalled(); expect(mocks.increment).not.toHaveBeenCalled();
  });
  it.each([{ status: 'PAID', reservationStatus: 'COMMITTED' }, { status: 'PENDING', reservationStatus: 'NONE' }])('refuses paid and legacy orders %o', async change => {
    mocks.orderFirst.mockResolvedValue({ ...active, ...change });
    await expect(cancelReservedOrder('u1', 'o1')).rejects.toMatchObject({ code: 'ORDER_NOT_CANCELLABLE' });
    expect(mocks.increment).not.toHaveBeenCalled();
  });
  it('returns404 for unowned order without mutation', async () => {
    mocks.orderFirst.mockResolvedValue(null);
    await expect(cancelReservedOrder('u2', 'o1')).rejects.toMatchObject({ status: 404 });
    expect(mocks.orderClaim).not.toHaveBeenCalled();
  });
  it('does not increment unless conditional claim succeeded', async () => {
    mocks.orderFirst.mockResolvedValue(active); mocks.orderClaim.mockResolvedValue({ count: 0 });
    await expect(cancelReservedOrder('u1', 'o1')).rejects.toMatchObject({ code: 'ORDER_RETRY' });
    expect(mocks.increment).not.toHaveBeenCalled();
  });
  it('only expires eligible orders and bounds job size', async () => {
    const now = new Date(); mocks.findExpired.mockResolvedValue([{ id: 'o1' }]); mocks.orderFirst.mockResolvedValue({ ...active, reservationExpiresAt: new Date(now.getTime() - 1) });
    expect(await expireOrderReservations(now)).toEqual({ processed: 1, released: 1, batchLimit: 50 });
    expect(mocks.findExpired).toHaveBeenCalledWith(expect.objectContaining({ take: 50, where: { status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: { lte: now } } }));
    expect(mocks.orderClaim).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ reservationReleaseReason: 'EXPIRED' }) }));
  });
});
