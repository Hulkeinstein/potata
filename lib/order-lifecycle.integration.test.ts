/** Dedicated ephemeral DB only. Never point this suite at a development or production database. */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { normalizeOrderInput } from './order-contract';
import { cancelReservedOrder, createReservedOrder, expireOrderReservations } from './order-service';
const enabled = process.env.RUN_ORDER_LIFECYCLE_INTEGRATION === '1'
  || (process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true');
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const loopback = ['127.0.0.1', 'localhost'].includes(url.hostname) && ['postgres:', 'postgresql:'].includes(url.protocol);
  const isolatedLocal = loopback && url.port === '55439' && ['/potata_launch_test_final', '/potata_review_test_final'].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true'
    && url.port === '5432' && url.pathname === '/test';
  if (!isolatedLocal && !githubTestDatabase) throw new Error('Commerce integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.');
}
let userId: string;
let secondUserId: string;
let productId: string;
let variantId: string;
const address = { recipientName: 'QA User', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'QA building 123' };
const input = (key = randomUUID(), quantity = 1) => normalizeOrderInput({ items: [{ productId, quantity }], idempotencyKey: key, shippingAddress: address });
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv('ORDER_RESERVATION_TTL_MINUTES', '15');
  const suffix = randomUUID();
  const [user, secondUser, product] = await Promise.all([
    prisma.user.create({ data: { email: `order-life-${suffix}@example.test`, name: 'QA', emailVerified: true } }),
    prisma.user.create({ data: { email: `order-life-second-${suffix}@example.test`, name: 'QA', emailVerified: true } }),
    prisma.product.create({ data: { id: suffix, name: 'Lifecycle QA', brand: 'QA', price: 100, imageUrl: '/qa.jpg', category: 'Top', variants: { create: { stock: 5 } } }, include: { variants: true } }),
  ]);
  userId = user.id; secondUserId = secondUser.id; productId = product.id; variantId = product.variants[0].id;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  if (!enabled) return;
  await prisma.order.deleteMany({ where: { userId: { in: [userId, secondUserId] } } });
  await prisma.product.deleteMany({ where: { id: productId } });
  await prisma.user.deleteMany({ where: { id: { in: [userId, secondUserId] } } });
});
const stock = async () => (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock;
describe.skipIf(!enabled)('order reservation lifecycle on isolated PostgreSQL', () => {
  it('concurrent same-key identical payload reserves exactly once', async () => {
    const request = input();
    const orders = await Promise.all([createReservedOrder(userId, request), createReservedOrder(userId, request)]);
    expect(orders[0].id).toBe(orders[1].id); expect(await stock()).toBe(4);
    expect(await prisma.order.count({ where: { userId } })).toBe(1);
    expect(await prisma.orderReservation.count({ where: { orderId: orders[0].id } })).toBe(1);
  });
  it('same key with changed payload conflicts without additional deduction', async () => {
    const key = randomUUID(); await createReservedOrder(userId, input(key));
    await expect(createReservedOrder(userId, input(key, 2))).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(await stock()).toBe(4);
  });
  it('concurrent different payloads under same key produce one winner', async () => {
    const key = randomUUID();
    const results = await Promise.allSettled([createReservedOrder(userId, input(key)), createReservedOrder(userId, input(key, 2))]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(1);
    const order = await prisma.order.findFirstOrThrow({ where: { userId } });
    const lines = await prisma.orderReservation.findMany({ where: { orderId: order.id } });
    expect(await stock()).toBe(5 - lines[0].quantity);
  });
  it('scopes an identical key to each user', async () => {
    const request = input();
    const [first, second] = await Promise.all([createReservedOrder(userId, request), createReservedOrder(secondUserId, request)]);
    expect(first.id).not.toBe(second.id); expect(await stock()).toBe(3);
  });
  it('last-stock race has one winner and never oversells', async () => {
    await prisma.productVariant.update({ where: { id: variantId }, data: { stock: 1 } });
    const results = await Promise.allSettled([createReservedOrder(userId, input()), createReservedOrder(secondUserId, input())]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1); expect(await stock()).toBe(0);
  });
  it('rolls back earlier line deduction when a later line fails', async () => {
    const request = normalizeOrderInput({ ...input(), items: [{ productId, quantity: 1 }, { productId: `${productId}z`, quantity: 1 }] });
    await expect(createReservedOrder(userId, request)).rejects.toMatchObject({ code: 'PRODUCT_UNAVAILABLE' });
    expect(await stock()).toBe(5); expect(await prisma.order.count({ where: { userId } })).toBe(0);
  });
  it('concurrent cancellation returns inventory exactly once, replay never reserves again', async () => {
    const request = input(); const order = await createReservedOrder(userId, request);
    const results = await Promise.all([cancelReservedOrder(userId, order.id), cancelReservedOrder(userId, order.id)]);
    expect(results.every(result => result.status === 'CANCELLED')).toBe(true); expect(await stock()).toBe(5);
    expect((await createReservedOrder(userId, request)).reservationStatus).toBe('RELEASED'); expect(await stock()).toBe(5);
  });
  it('cancel and expiry race restore inventory only once', async () => {
    const order = await createReservedOrder(userId, input());
    await prisma.order.update({ where: { id: order.id }, data: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    await Promise.all([cancelReservedOrder(userId, order.id), expireOrderReservations()]);
    expect(await stock()).toBe(5);
    expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: 'CANCELLED', reservationStatus: 'RELEASED', reservationReleaseReason: 'EXPIRED' });
  });
  it('duplicate expiry workers cannot return stock twice', async () => {
    const order = await createReservedOrder(userId, input());
    await prisma.order.update({ where: { id: order.id }, data: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    await Promise.all([expireOrderReservations(), expireOrderReservations()]); expect(await stock()).toBe(5);
  });
  it('does not release live reservations or other user reservations by cancellation', async () => {
    const order = await createReservedOrder(userId, input());
    await expect(cancelReservedOrder(secondUserId, order.id)).rejects.toMatchObject({ status: 404 });
    await expireOrderReservations(); expect(await stock()).toBe(4);
  });
  it('does not release legacy or paid orders', async () => {
    const legacy = await prisma.order.create({ data: { userId, items: [], subtotal: 0, shipping: 0, total: 0, status: 'PENDING' } });
    await expect(cancelReservedOrder(userId, legacy.id)).rejects.toMatchObject({ code: 'ORDER_NOT_CANCELLABLE' });
    const paid = await createReservedOrder(userId, input());
    await prisma.order.update({ where: { id: paid.id }, data: { status: 'PAID', reservationStatus: 'COMMITTED', reservationExpiresAt: new Date(0) } });
    await expect(cancelReservedOrder(userId, paid.id)).rejects.toMatchObject({ code: 'ORDER_NOT_CANCELLABLE' });
    await expireOrderReservations(); expect(await stock()).toBe(4);
  });
  it('refuses legacy same-key replay with no hash', async () => {
    const key = randomUUID();
    await prisma.order.create({ data: { userId, items: [], subtotal: 0, shipping: 0, total: 0, idempotencyKey: key } });
    await expect(createReservedOrder(userId, input(key))).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' }); expect(await stock()).toBe(5);
  });
});

describe.skipIf(!enabled)('결제 대기 주문 정책과 동시 주문 (실제 DB)', () => {
  const SIZES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
  let buyers: string[]; let item: string;
  /** 크기 순서와 옵션 id 순서를 반대로 만들어, 주문 줄의 순서와 재고를 잠그는 순서가 다르게 한다. */
  const variantOf = (size: string) => `${item}-${SIZES.length - 1 - SIZES.indexOf(size)}`;
  const order = (buyer: string, ...lines: [size: string, quantity: number][]) => createReservedOrder(buyer, normalizeOrderInput({ items: lines.map(([size, quantity]) => ({ productId: item, size, quantity })), idempotencyKey: randomUUID(), shippingAddress: address }));
  const stockOf = async (size: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantOf(size) } })).stock;
  const failures = (results: PromiseSettledResult<unknown>[]) => results.flatMap(result => result.status === 'rejected' ? [(result.reason as { code?: string }).code ?? String(result.reason)] : []);

  beforeEach(async () => {
    item = randomUUID();
    await prisma.product.create({ data: { id: item, name: 'Policy QA', brand: 'QA', price: 100, imageUrl: '/qa.jpg', category: 'Top', variants: { create: SIZES.map(size => ({ id: variantOf(size), size, stock: 20 })) } } });
    buyers = (await Promise.all(SIZES.map((_, index) => prisma.user.create({ data: { email: `order-policy-${index}-${item}@example.test`, name: 'QA', emailVerified: true }, select: { id: true } })))).map(user => user.id);
  });
  afterEach(async () => {
    await prisma.order.deleteMany({ where: { userId: { in: buyers } } });
    await prisma.product.deleteMany({ where: { id: item } });
    await prisma.user.deleteMany({ where: { id: { in: buyers } } });
  });

  it('대기 1건인 회원이 다른 주문 5건을 동시에 보내면 1건만 저장된다', async () => {
    await order(buyers[0], ['A', 1]);
    const results = await Promise.allSettled(['B', 'C', 'D', 'E', 'F'].map(size => order(buyers[0], [size, 1])));
    expect(failures(results)).toEqual(Array(4).fill('OPEN_ORDER_LIMIT'));
    expect(await prisma.order.count({ where: { userId: buyers[0] } })).toBe(2);
    expect((await Promise.all(['B', 'C', 'D', 'E', 'F'].map(stockOf))).reduce((sum, value) => sum + value, 0)).toBe(99);
  });
  it('6개짜리 주문 두 건을 동시에 보내면 합계 10개를 넘지 않는다', async () => {
    const results = await Promise.allSettled([order(buyers[0], ['A', 3], ['B', 3]), order(buyers[0], ['C', 3], ['D', 3])]);
    expect(failures(results)).toEqual(['OPEN_ORDER_LIMIT']);
    expect((await Promise.all(['A', 'B', 'C', 'D'].map(stockOf))).reduce((sum, value) => sum + value, 0)).toBe(74);
  });
  it('서로 다른 회원 10명이 다른 옵션을 동시에 주문하면 모두 저장된다', async () => {
    expect(failures(await Promise.allSettled(buyers.map((buyer, index) => order(buyer, [SIZES[index], 1]))))).toEqual([]);
    expect(await Promise.all(SIZES.map(stockOf))).toEqual(Array(10).fill(19));
  });
  it('서로 다른 회원 10명이 같은 옵션을 동시에 주문하면 재고가 정확히 10개 준다', async () => {
    expect(failures(await Promise.allSettled(buyers.map(buyer => order(buyer, ['A', 1]))))).toEqual([]);
    expect(await stockOf('A')).toBe(10);
  });
  it('같은 옵션들의 주문과 취소가 겹쳐도 모두 끝나고 재고가 맞는다', async () => {
    for (let round = 0; round < 5; round++) {
      const previous = await order(buyers[0], ['A', 1], ['B', 1]);
      const results = await Promise.allSettled([cancelReservedOrder(buyers[0], previous.id), order(buyers[round + 1], ['A', 1], ['B', 1])]);
      expect(failures(results)).toEqual([]);
    }
    expect([await stockOf('A'), await stockOf('B')]).toEqual([15, 15]);
  });
  it('뒤 옵션의 마지막 1개를 다투다 실패한 주문은 앞 옵션의 재고를 되돌린다', async () => {
    // A의 옵션 id가 B보다 뒤라서 B를 먼저 차감한다.
    await prisma.productVariant.update({ where: { id: variantOf('A') }, data: { stock: 1 } });
    const results = await Promise.allSettled(buyers.slice(0, 2).map(buyer => order(buyer, ['A', 1], ['B', 1])));
    expect(failures(results)).toEqual(['INVENTORY_UNAVAILABLE']);
    expect([await stockOf('A'), await stockOf('B')]).toEqual([0, 19]);
  });
  it('만료됐지만 풀리지 않은 주문도 세고, 취소하면 다시 주문할 수 있다', async () => {
    const first = await order(buyers[0], ['A', 1]); await order(buyers[0], ['B', 1]);
    await prisma.order.updateMany({ where: { userId: buyers[0] }, data: { reservationExpiresAt: new Date(0) } });
    await expect(order(buyers[0], ['C', 1])).rejects.toMatchObject({ code: 'OPEN_ORDER_LIMIT' });
    await cancelReservedOrder(buyers[0], first.id);
    expect(await order(buyers[0], ['C', 1])).toMatchObject({ status: 'PENDING' });
  });
  it('예약이 없는 예전 주문과 결제된 주문은 세지 않는다', async () => {
    const paid = await order(buyers[0], ['A', 5]);
    await prisma.order.update({ where: { id: paid.id }, data: { status: 'PAID', reservationStatus: 'COMMITTED' } });
    for (let i = 0; i < 2; i++) await prisma.order.create({ data: { userId: buyers[0], items: [], subtotal: 0, shipping: 0, total: 0 } });
    expect(await order(buyers[0], ['A', 5], ['B', 5])).toMatchObject({ status: 'PENDING' });
  });
});
