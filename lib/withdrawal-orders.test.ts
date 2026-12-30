import { Prisma } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as commerce from './commerce-schema';
import { cancelReservedOrder, createReservedOrder, OrderServiceError } from './order-service';
import { beginPaymentAttempt, PaymentServiceError } from './payment-service';
import { settleOrdersForWithdrawal } from './withdrawal-orders';

const transaction = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ prisma: { $transaction: transaction } }));
const now = new Date('2026-12-30T00:00:00Z');
const blocked = { ok: false, reason: 'ORDER_IN_PROGRESS' };
const attempt = (status: string, reviewStatus = 'OPEN', reviewReason: string | null = null, events: { id: string }[] = []) =>
  ({ status, reviewStatus, reviewReason, events });
const active = { id: 'a', status: 'PENDING', reservationStatus: 'ACTIVE', reservations: [{ variantId: 'v2', quantity: 2 }], paymentAttempt: null };
const none = { ...active, id: 'b', reservationStatus: 'NONE', reservations: [] };
const paid = { ...none, id: 'c', status: 'PAID', reservationStatus: 'COMMITTED', shippingAddress: { city: 'Dubai' }, paymentAttempt: attempt('SUCCEEDED') };
const cancelled = { ...none, id: 'd', status: 'CANCELLED', reservationStatus: 'RELEASED' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  transaction.mockReset();
});

function fixture(rows: (Omit<typeof active, 'paymentAttempt'> & { paymentAttempt: ReturnType<typeof attempt> | null })[]) {
  vi.spyOn(commerce, 'commerceSchemaReady').mockReturnValue(true);
  const orders = structuredClone(rows);
  const stock = new Map([['v2', 3]]);
  const lock = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => Prisma.sql(strings, ...values));
  const read = vi.fn().mockResolvedValue(orders);
  const update = vi.fn(({ where, data }) => {
    const row = orders.find(order => order.id === where.id && order.status === where.status && order.reservationStatus === where.reservationStatus);
    if (row) Object.assign(row, data);
    return { count: row ? 1 : 0 };
  });
  const increment = vi.fn(({ where, data }) => stock.set(where.id, (stock.get(where.id) ?? 0) + data.stock.increment));
  const revision = vi.fn();
  const tx = {
    $queryRaw: lock,
    order: {
      findMany: read, updateMany: update,
      findFirst: ({ where }: { where: { id: string } }) => orders.find(row => row.id === where.id),
      findUniqueOrThrow: ({ where }: { where: { id: string } }) => orders.find(row => row.id === where.id),
    },
    paymentAttempt: { updateMany: revision }, productVariant: { update: increment },
  } as unknown as Prisma.TransactionClient;
  const settle = () => settleOrdersForWithdrawal(tx, 'user1', now);
  const noWrites = () => {
    expect(update).not.toHaveBeenCalled();
    expect(increment).not.toHaveBeenCalled();
    expect(revision).not.toHaveBeenCalled();
  };
  return { settle, orders, stock, lock, read, update, increment, revision, noWrites };
}

describe('탈퇴 전 주문 정리', () => {
  it.each([[], ['PAID', 'CANCELLED'], ['PAID', 'PENDING']].map(statuses => ({ statuses })))('구형 주문 열만 읽는다 $statuses', async ({ statuses }) => {
    vi.spyOn(commerce, 'commerceSchemaReady').mockReturnValue(false);
    const findMany = vi.fn().mockResolvedValue(statuses.map(status => ({ status })));
    const tx = { order: { findMany } } as unknown as Prisma.TransactionClient;
    expect(await settleOrdersForWithdrawal(tx, 'user1', now)).toEqual(statuses.includes('PENDING') ? blocked : { ok: true });
    expect(findMany).toHaveBeenCalledExactlyOnceWith({ where: { userId: 'user1' }, select: commerce.legacyOrderSelect });
  });

  it('ACTIVE 수량만 한 번 반환하고 NONE은 취소만 하며 PAID는 그대로 둔다', async () => {
    const f = fixture([active, none, paid]);
    expect(await f.settle()).toEqual({ ok: true });
    expect(f.stock.get('v2')).toBe(5);
    expect(f.orders[0]).toMatchObject({ status: 'CANCELLED', reservationStatus: 'RELEASED', reservationReleasedAt: now });
    expect(f.orders[1]).toEqual({ ...none, status: 'CANCELLED' });
    expect(f.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'b', userId: 'user1', status: 'PENDING', reservationStatus: 'NONE', paymentAttempt: null }, data: { status: 'CANCELLED' },
    });
    expect(await f.settle()).toEqual({ ok: true });
    expect(f.stock.get('v2')).toBe(5);
    expect(f.increment).toHaveBeenCalledTimes(1);
    expect(f.update).toHaveBeenCalledTimes(2);
    expect(f.revision).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: { orderId: 'a' } }));
    expect(f.orders[2]).toEqual(paid);
  });

  it('주문과 결제를 먼저 잠그고 여러 주문의 옵션을 모아 한 번에 잠근다', async () => {
    const f = fixture([active, { ...active, id: 'b', reservations: [...active.reservations, { variantId: 'v1', quantity: 1 }] }]);
    expect(await f.settle()).toEqual({ ok: true });
    const locks = await Promise.all(f.lock.mock.results.map(result => result.value as Promise<Prisma.Sql>));
    expect(locks.map(query => query.sql.replace(/\s+/g, ' ').trim())).toEqual([
      'SELECT "id" FROM "Order" WHERE "userId" = ? ORDER BY "id" FOR UPDATE',
      'SELECT "id" FROM "PaymentAttempt" WHERE "orderId" IN (SELECT "id" FROM "Order" WHERE "userId" = ?) ORDER BY "id" FOR UPDATE',
      'SELECT "id" FROM "ProductVariant" WHERE "id" IN (?,?) ORDER BY "id" FOR UPDATE',
    ]);
    expect(locks.map(query => query.values)).toEqual([['user1'], ['user1'], ['v1', 'v2']]);
    const [orders, attempts, variants] = f.lock.mock.invocationCallOrder;
    expect(orders).toBeLessThan(attempts);
    expect(attempts).toBeLessThan(f.read.mock.invocationCallOrder[0]);
    expect(f.read.mock.invocationCallOrder[0]).toBeLessThan(variants);
    expect(variants).toBeLessThan(f.update.mock.invocationCallOrder[0]);
    expect(f.read).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user1' }, orderBy: { id: 'asc' },
      select: expect.objectContaining({ paymentAttempt: { select: expect.objectContaining({
        events: expect.objectContaining({ where: { result: { in: ['REVIEW', 'REJECTED'] } } }),
      }) } }),
    }));
    expect(f.update.mock.calls.map(([args]) => args.where.id)).toEqual(['a', 'b']);
  });

  it.each([
    ...['CREATED', 'PENDING', 'REQUIRES_REVIEW', 'FAILED', 'CANCELLED'].map(status => ({ ...paid, paymentAttempt: attempt(status) })),
    { ...paid, paymentAttempt: attempt('REQUIRES_REVIEW', 'REVIEWED') },
    { ...paid, paymentAttempt: attempt('SUCCEEDED', 'OPEN', 'MISMATCH') },
    { ...paid, paymentAttempt: attempt('SUCCEEDED', 'IN_PROGRESS', null, [{ id: 'review' }]) },
    { ...cancelled, paymentAttempt: attempt('FAILED', 'OPEN', null, [{ id: 'rejected' }]) },
    { ...cancelled, paymentAttempt: attempt('SUCCEEDED') },
    { ...active, id: 'c', paymentAttempt: attempt('FAILED') },
    { ...none, id: 'c', paymentAttempt: attempt('CANCELLED') },
    { ...none, id: 'c', reservationStatus: 'RELEASED' },
    { ...none, id: 'c', reservationStatus: 'COMMITTED' },
  ])('차단 사유가 섞이면 취소 후보도 쓰지 않는다 %#', async row => {
    const f = fixture([active, none, row]);
    expect(await f.settle()).toEqual(blocked);
    f.noWrites();
  });

  it('검토 완료와 정상 결제의 OPEN은 허용하고 완료된 주문은 보존한다', async () => {
    const f = fixture([paid, cancelled, { ...paid, id: 'e', paymentAttempt: attempt('SUCCEEDED', 'REVIEWED', 'CHECK', [{ id: 'review' }]) },
      { ...cancelled, id: 'f', paymentAttempt: attempt('FAILED') }, { ...cancelled, id: 'g', paymentAttempt: attempt('CANCELLED') }]);
    expect(await f.settle()).toEqual({ ok: true });
    f.noWrites();
  });

  it('조건부 취소가 실패하면 전체 처리를 중단한다', async () => {
    const f = fixture([none]);
    f.update.mockReturnValueOnce({ count: 0 });
    await expect(f.settle()).rejects.toMatchObject({ status: 409, code: 'ORDER_RETRY' });
  });
});

describe('탈퇴와 회원 주문 쓰기의 경합', () => {
  const create = () => createReservedOrder('user1', {
    items: [{ productId: 'p1', quantity: 1, size: '', color: '' }], idempotencyKey: 'request-key-123456',
    shippingAddress: { recipientName: 'QA', phone: '12345678', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'Test building' },
  });
  const cancel = () => cancelReservedOrder('user1', 'o1');
  const pay = () => beginPaymentAttempt('user1', 'o1', 'qa_psp');
  const cases = [
    { name: '주문 생성', run: create, error: OrderServiceError },
    { name: '결제 시작', run: pay, error: PaymentServiceError },
    { name: '주문 취소', run: cancel, error: OrderServiceError },
  ];
  function memberTx() {
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'true');
    const lock = vi.fn().mockResolvedValue([{ id: 'user1' }]);
    const consent = vi.fn().mockResolvedValue([{ userId: 'user1' }]);
    const lookup = vi.fn();
    transaction.mockImplementation(operation => operation({
      $queryRaw: lock, userConsent: { findMany: consent },
      order: { findFirst: lookup, findUnique: lookup }, paymentAttempt: { findFirst: lookup },
    }));
    return { lock, consent, lookup };
  }
  const conflict = (originalCode: string) => ({ code: 'P2010', meta: { driverAdapterError: { cause: { originalCode } } } });

  it.each(cases)('$name 잠금 충돌 후 탈퇴했으면 401로 거절한다', async ({ run, error }) => {
    const { lock, lookup } = memberTx();
    lock.mockRejectedValueOnce(conflict('40001'));
    const result = run();
    await expect(result).rejects.toBeInstanceOf(error);
    await expect(result).rejects.toMatchObject({ status: 401, code: 'MEMBER_GONE' });
    expect(lock).toHaveBeenCalledTimes(2);
    expect(lookup).not.toHaveBeenCalled();
  });
  it.each(cases)('$name 교착이 계속되면 네 번만 시도한다', async ({ run, error }) => {
    const { lock } = memberTx();
    lock.mockRejectedValue(conflict('40P01'));
    const result = run();
    await expect(result).rejects.toBeInstanceOf(error);
    await expect(result).rejects.toMatchObject({ status: 409 });
    expect(transaction).toHaveBeenCalledTimes(4);
  });
  it.each(cases.slice(0, 2))('$name 중복 키 재조회 전 탈퇴하면 기존 기록을 반환하지 않는다', async ({ run, error }) => {
    const { lock, consent, lookup } = memberTx();
    consent.mockResolvedValueOnce([]);
    lookup.mockRejectedValueOnce({ code: 'P2002' });
    const result = run();
    await expect(result).rejects.toBeInstanceOf(error);
    await expect(result).rejects.toMatchObject({ status: 401, code: 'MEMBER_GONE' });
    expect(lock).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
