import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ transaction: vi.fn(), orderUnique: vi.fn(), outsideUnique: vi.fn(), orderFirst: vi.fn(), orderCreate: vi.fn(), orderClaim: vi.fn(), orderFinal: vi.fn(), findExpired: vi.fn(), openOrders: vi.fn(), lock: vi.fn(), products: vi.fn(), decrement: vi.fn(), increment: vi.fn(), paymentRevision: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { $transaction: mocks.transaction, order: { findUnique: mocks.outsideUnique, findMany: mocks.findExpired } } }));
import { assertOrderAllowed, createReservedOrder, cancelReservedOrder, expireOrderReservations, getReservationTtlMinutes, hasOrderForKey, isClosedOrder, orderRequestHash, OrderServiceError } from './order-service';
import { normalizeOrderInput } from './order-contract';
const input = normalizeOrderInput({ items: [{ productId: 'p1', quantity: 2 }], idempotencyKey: 'request-key-123456', shippingAddress: { recipientName: 'QA User', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'Test building 123' } });
const product = { id: 'p1', name: 'Jacket', brand: 'QA', price: 250, imageUrl: '/image.jpg', isActive: true, variants: [{ id: 'v1', size: '', color: '', stock: 2, isManuallySoldOut: false }] };
const tx = { $queryRaw: mocks.lock, userConsent: { findMany: vi.fn() }, paymentAttempt: { updateMany: mocks.paymentRevision }, order: { findMany: mocks.openOrders, findUnique: mocks.orderUnique, findFirst: mocks.orderFirst, create: mocks.orderCreate, updateMany: mocks.orderClaim, findUniqueOrThrow: mocks.orderFinal }, product: { findMany: mocks.products }, productVariant: { updateMany: mocks.decrement, update: mocks.increment } };
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv('ORDER_RESERVATION_TTL_MINUTES', '15');
  mocks.transaction.mockImplementation(operation => operation(tx));
  mocks.openOrders.mockResolvedValue([]); mocks.lock.mockImplementation(({ values }) => [{ id: values[0] }]);
  tx.userConsent.findMany.mockResolvedValue([]);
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
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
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
    mocks.transaction.mockRejectedValueOnce({ code: 'P2002' });
    mocks.orderUnique.mockResolvedValue({ id: 'winner', requestHash: orderRequestHash(input) });
    expect(await createReservedOrder('u1', input)).toMatchObject({ id: 'winner' });
    expect(mocks.orderUnique).toHaveBeenCalledWith({ where: { userId_idempotencyKey: { userId: 'u1', idempotencyKey: input.idempotencyKey } } });
    expect(tx.userConsent.findMany).toHaveBeenCalledBefore(mocks.orderUnique);
    expect(mocks.outsideUnique).not.toHaveBeenCalled();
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
const openOrder = (id: string, lines: [productId: string, quantity: number][]) => ({ id, reservations: lines.map(([productId, quantity]) => ({ quantity, variant: { productId, size: '', color: '' } })) });
const items = (...lines: [productId: string, quantity: number][]) => ({ ...input, items: lines.map(([productId, quantity]) => ({ productId, quantity, size: '', color: '' })) });
describe('결제 대기 주문 정책', () => {
  it('회원 잠금 → 재전송 확인 → 대기 확인 → 재고 차감 순서로 처리한다', async () => {
    await createReservedOrder('u1', input);
    const order = [mocks.lock, tx.userConsent.findMany, mocks.orderUnique, mocks.openOrders, mocks.products, mocks.decrement, mocks.orderCreate].map(mock => mock.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const [query] = mocks.lock.mock.calls[0];
    expect(query.sql.trim()).toBe('SELECT "id" FROM "User" WHERE "id" IN (?) ORDER BY "id" FOR NO KEY UPDATE'); expect(query.values).toEqual(['u1']);
    expect(mocks.openOrders).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1', status: 'PENDING', reservationStatus: 'ACTIVE' }, orderBy: { createdAt: 'asc' } }));
  });
  it.each([['옵션 6개', items(['p1', 6])], ['합계 11개', items(['p1', 5], ['p2', 5], ['p3', 1])]])('%s는 저장하지 않는다', async (_name, request) => {
    await expect(createReservedOrder('u1', request)).rejects.toMatchObject({ status: 400, code: 'ORDER_QUANTITY_LIMIT' });
    expect(mocks.decrement).not.toHaveBeenCalled(); expect(mocks.orderCreate).not.toHaveBeenCalled();
  });
  it.each([
    ['대기 2건', [openOrder('a', [['x', 1]]), openOrder('b', [['y', 1]])], items(['p1', 1]), ['a', 'b']],
    ['같은 옵션 합계 6개', [openOrder('a', [['p1', 3]])], items(['p1', 3]), ['a']],
    ['전체 합계 11개', [openOrder('a', [['x', 3]])], items(['p1', 5], ['p2', 3]), ['a']],
  ])('%s면 막고 대기 주문을 알려 준다', async (_name, open, request, orderIds) => {
    mocks.openOrders.mockResolvedValue(open);
    await expect(createReservedOrder('u1', request)).rejects.toMatchObject({ status: 409, code: 'OPEN_ORDER_LIMIT', orderIds });
    expect(mocks.decrement).not.toHaveBeenCalled();
  });
  it('대기 1건과 합쳐 정확히 10개면 주문된다', async () => {
    mocks.openOrders.mockResolvedValue([openOrder('a', [['x', 3]])]);
    mocks.products.mockResolvedValue([{ ...product, variants: [{ ...product.variants[0], stock: 9 }] }, { ...product, id: 'p2', variants: [{ ...product.variants[0], id: 'v2', stock: 9 }] }]);
    expect(await createReservedOrder('u1', items(['p1', 5], ['p2', 2]))).toMatchObject({ id: 'o1' });
  });
  it('이미 저장된 주문의 재전송은 지금의 수량·대기 정책과 무관하다', async () => {
    const large = items(['p1', 6]);
    mocks.orderUnique.mockResolvedValue({ id: 'o1', requestHash: orderRequestHash(large) });
    mocks.openOrders.mockResolvedValue([openOrder('a', [['x', 5]]), openOrder('b', [['y', 5]])]);
    expect(await createReservedOrder('u1', large)).toMatchObject({ id: 'o1' });
    expect(mocks.openOrders).not.toHaveBeenCalled();
  });
  it('재고는 옵션 id 순서로 차감하고 주문 내용의 순서는 그대로 둔다', async () => {
    mocks.products.mockResolvedValue([{ ...product, variants: [{ ...product.variants[0], id: 'v9' }] }, { ...product, id: 'p2', variants: [{ ...product.variants[0], id: 'v1' }] }]);
    const order = await createReservedOrder('u1', items(['p1', 1], ['p2', 2]));
    expect(mocks.decrement.mock.calls.map(([query]) => query.where.id)).toEqual(['v1', 'v9']);
    expect((order.items as unknown as { productId: string }[]).map(item => item.productId)).toEqual(['p1', 'p2']);
  });
  it('두 번째 옵션의 재고가 모자라면 주문을 만들지 않는다', async () => {
    mocks.products.mockResolvedValue([product, { ...product, id: 'p2', variants: [{ ...product.variants[0], id: 'v2' }] }]);
    mocks.decrement.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await expect(createReservedOrder('u1', items(['p1', 1], ['p2', 1]))).rejects.toMatchObject({ code: 'INVENTORY_UNAVAILABLE' });
    expect(mocks.orderCreate).not.toHaveBeenCalled();
  });
  it('저장 전 확인은 transaction 없이 같은 정책을 쓴다', async () => {
    mocks.findExpired.mockResolvedValue([]);
    await expect(assertOrderAllowed('u1', input)).resolves.toBeUndefined();
    await expect(assertOrderAllowed('u1', items(['p1', 6]))).rejects.toMatchObject({ code: 'ORDER_QUANTITY_LIMIT' });
    mocks.findExpired.mockResolvedValue([openOrder('a', [['p1', 4]])]);
    await expect(assertOrderAllowed('u1', input)).rejects.toMatchObject({ code: 'OPEN_ORDER_LIMIT', orderIds: ['a'] });
    vi.stubEnv('ORDER_RESERVATION_TTL_MINUTES', undefined);
    await expect(assertOrderAllowed('u1', input)).rejects.toMatchObject({ status: 503 });
    await expect(assertOrderAllowed('u1', items(['p1', 6]))).rejects.toMatchObject({ code: 'ORDER_QUANTITY_LIMIT' });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it('같은 회원·같은 key의 주문이 있는지 알려 준다', async () => {
    mocks.outsideUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'o1' });
    expect(await hasOrderForKey('u1', 'key')).toBe(false); expect(await hasOrderForKey('u1', 'key')).toBe(true);
    expect(mocks.outsideUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_idempotencyKey: { userId: 'u1', idempotencyKey: 'key' } } }));
  });
  it('취소됐거나 예약이 만료된 대기 주문만 닫힌 주문이다', () => {
    const now = new Date(1_000);
    const order = (status: string, reservationStatus: string, at: number | null) => ({ status, reservationStatus, reservationExpiresAt: at === null ? null : new Date(at) });
    expect(isClosedOrder(order('CANCELLED', 'RELEASED', 5_000), now)).toBe(true);
    expect(isClosedOrder(order('PENDING', 'ACTIVE', 1_000), now)).toBe(true);
    expect(isClosedOrder(order('PENDING', 'ACTIVE', 1_001), now)).toBe(false);
    expect(isClosedOrder(order('PAID', 'COMMITTED', 0), now)).toBe(false);
  });
});
const active = { id: 'o1', userId: 'u1', status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: new Date(Date.now() + 60_000), reservations: [{ variantId: 'v1', quantity: 2 }] };
describe('reservation release', () => {
  it('claims owned pending reservation before incrementing stock', async () => {
    mocks.orderFirst.mockResolvedValue(active);
    await cancelReservedOrder('u1', 'o1');
    expect(mocks.lock).toHaveBeenCalledBefore(tx.userConsent.findMany);
    expect(tx.userConsent.findMany).toHaveBeenCalledBefore(mocks.orderFirst);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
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
