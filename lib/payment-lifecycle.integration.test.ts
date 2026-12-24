/** Dedicated disposable database only; never runs against a development or production DB. */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { normalizeOrderInput } from './order-contract';
import { cancelReservedOrder, createReservedOrder, expireOrderReservations } from './order-service';
import { beginPaymentAttempt, bindProviderPayment, processVerifiedPaymentEvent } from './payment-service';
import { hasPurchasedProduct } from './reviews';
const enabled = process.env.RUN_PAYMENT_LIFECYCLE_INTEGRATION === '1'
  || (process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true');
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const loopback = ['127.0.0.1', 'localhost'].includes(url.hostname) && ['postgres:', 'postgresql:'].includes(url.protocol);
  const isolatedLocal = loopback && url.port === '55439' && ['/potata_payment_test_final', '/potata_review_test_final'].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true'
    && url.port === '5432' && url.pathname === '/test';
  if (!isolatedLocal && !githubTestDatabase) throw new Error('Commerce integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.');
}
let userId: string; let otherUserId: string; let productId: string; let variantId: string;
const address = { recipientName: 'QA Buyer', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'QA building 123' };
const stock = async () => (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock;
const orderState = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
async function pendingPayment() {
  const order = await createReservedOrder(userId, normalizeOrderInput({ idempotencyKey: randomUUID(), items: [{ productId, quantity: 1 }], shippingAddress: address }));
  const attempt = await beginPaymentAttempt(userId, order.id, 'qa_psp');
  const externalPaymentId = randomUUID(); await bindProviderPayment(attempt.id, 'qa_psp', externalPaymentId);
  const event = { provider: 'qa_psp', eventId: randomUUID(), attemptId: attempt.id, externalPaymentId, amountMinor: attempt.amountMinor, currency: 'AED', kind: 'SUCCEEDED' as const };
  return { order, attempt, event };
}
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'true'); vi.stubEnv('ORDER_RESERVATION_TTL_MINUTES', '15');
  const suffix = randomUUID();
  const [user, other, product] = await Promise.all([
    prisma.user.create({ data: { email: `payment-qa-${suffix}@example.test`, name: 'QA', emailVerified: true } }),
    prisma.user.create({ data: { email: `payment-other-${suffix}@example.test`, name: 'QA', emailVerified: true } }),
    prisma.product.create({ data: { id: suffix, name: 'Payment QA', brand: 'QA', price: 100, imageUrl: '/qa.jpg', category: 'Top', variants: { create: { stock: 5 } } }, include: { variants: true } }),
  ]);
  userId = user.id; otherUserId = other.id; productId = product.id; variantId = product.variants[0].id;
});
afterEach(async () => {
  vi.unstubAllEnvs(); if (!enabled) return;
  const orders = await prisma.order.findMany({ where: { userId: { in: [userId, otherUserId] } }, select: { id: true } });
  const orderIds = orders.map(order => order.id);
  await prisma.paymentEvent.deleteMany({ where: { attempt: { orderId: { in: orderIds } } } });
  await prisma.paymentAttempt.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { userId: { in: [userId, otherUserId] } } });
  await prisma.product.deleteMany({ where: { id: productId } });
  await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
});
describe.skipIf(!enabled)('payment ledger and reservation lifecycle on isolated PostgreSQL', () => {
  it('concurrent attempt creation is single and never takes a client amount', async () => {
    const order = await createReservedOrder(userId, normalizeOrderInput({ idempotencyKey: randomUUID(), items: [{ productId, quantity: 1 }], shippingAddress: address }));
    const attempts = await Promise.all([beginPaymentAttempt(userId, order.id, 'qa_psp'), beginPaymentAttempt(userId, order.id, 'qa_psp')]);
    expect(attempts[0].id).toBe(attempts[1].id); expect(attempts[0].amountMinor).toBe(13000);
    await expect(beginPaymentAttempt(otherUserId, order.id, 'qa_psp')).rejects.toMatchObject({ status: 404 });
    await expect(beginPaymentAttempt(userId, order.id, 'different')).rejects.toMatchObject({ status: 409 });
    expect(await prisma.paymentAttempt.count({ where: { orderId: order.id } })).toBe(1);
  });
  it('success commits once, qualifies purchase, and ignores reordered failure', async () => {
    const { order, event } = await pendingPayment();
    expect(await hasPurchasedProduct(userId, productId)).toBe(false);
    const events = await Promise.all([processVerifiedPaymentEvent(event), processVerifiedPaymentEvent(event)]);
    expect(events[0].id).toBe(events[1].id); expect(events[0]).toMatchObject({ result: 'APPLIED', amountMinor: 13000, currency: 'AED', externalPaymentId: event.externalPaymentId });
    expect(await orderState(order.id)).toMatchObject({ status: 'PAID', reservationStatus: 'COMMITTED' });
    expect(await hasPurchasedProduct(userId, productId)).toBe(true); expect(await stock()).toBe(4);
    expect((await processVerifiedPaymentEvent({ ...event, eventId: randomUUID(), kind: 'FAILED' })).result).toBe('IGNORED');
    await expect(cancelReservedOrder(userId, order.id)).rejects.toMatchObject({ status: 409 });
    await expireOrderReservations(); expect(await stock()).toBe(4);
  });
  it('same event identifier with changed content conflicts without state changes', async () => {
    const { event } = await pendingPayment(); await processVerifiedPaymentEvent(event);
    await expect(processVerifiedPaymentEvent({ ...event, currency: 'USD' })).rejects.toMatchObject({ code: 'PAYMENT_EVENT_CONFLICT' }); expect(await stock()).toBe(4);
  });
  it('definitive failure releases once and a late success is review only', async () => {
    const { order, event, attempt } = await pendingPayment();
    const failure = { ...event, kind: 'FAILED' };
    await Promise.all([processVerifiedPaymentEvent(failure), processVerifiedPaymentEvent(failure)]);
    expect(await stock()).toBe(5); expect(await orderState(order.id)).toMatchObject({ status: 'CANCELLED', reservationStatus: 'RELEASED' });
    expect((await processVerifiedPaymentEvent({ ...event, eventId: randomUUID() })).result).toBe('REVIEW');
    expect(await prisma.paymentAttempt.findUnique({ where: { id: attempt.id } })).toMatchObject({ status: 'REQUIRES_REVIEW' }); expect(await stock()).toBe(5);
    expect(await hasPurchasedProduct(userId, productId)).toBe(false);
  });
  it('cancel and payment success race has exactly one consistent outcome', async () => {
    const { order, event } = await pendingPayment();
    await Promise.allSettled([cancelReservedOrder(userId, order.id), processVerifiedPaymentEvent(event)]);
    const current = await orderState(order.id);
    if (current.status === 'PAID') { expect(current.reservationStatus).toBe('COMMITTED'); expect(await stock()).toBe(4); }
    else { expect(current).toMatchObject({ status: 'CANCELLED', reservationStatus: 'RELEASED' }); expect(await stock()).toBe(5); }
  });
  it('expiry and late success race returns stock once and never marks paid', async () => {
    const { order, event } = await pendingPayment();
    await prisma.order.update({ where: { id: order.id }, data: { reservationExpiresAt: new Date(0) } });
    await Promise.all([expireOrderReservations(), processVerifiedPaymentEvent(event)]);
    expect(await orderState(order.id)).toMatchObject({ status: 'CANCELLED', reservationStatus: 'RELEASED' }); expect(await stock()).toBe(5);
  });
  it.each([{ amountMinor: 1 }, { currency: 'USD' }, { externalPaymentId: 'other-provider-id' }])('rejects mismatched success and never auto-resolves review %o', async mismatch => {
    const { order, event, attempt } = await pendingPayment();
    expect((await processVerifiedPaymentEvent({ ...event, ...mismatch })).result).toBe('REJECTED');
    expect((await processVerifiedPaymentEvent({ ...event, eventId: randomUUID() })).result).toBe('REVIEW');
    expect(await orderState(order.id)).toMatchObject({ status: 'PENDING', reservationStatus: 'ACTIVE' }); expect(await stock()).toBe(4);
    expect(await prisma.paymentAttempt.findUnique({ where: { id: attempt.id } })).toMatchObject({ status: 'REQUIRES_REVIEW' });
  });
  it('rejects order snapshot drift without confirming payment', async () => {
    const { order, event } = await pendingPayment(); await prisma.order.update({ where: { id: order.id }, data: { total: 200 } });
    expect((await processVerifiedPaymentEvent(event)).result).toBe('REJECTED'); expect((await orderState(order.id)).status).toBe('PENDING');
  });
  it('provider binding cannot switch or attach to an expired order', async () => {
    const { event, attempt } = await pendingPayment();
    await expect(bindProviderPayment(attempt.id, 'qa_psp', randomUUID())).rejects.toMatchObject({ status: 409 });
    expect((await bindProviderPayment(attempt.id, 'qa_psp', event.externalPaymentId)).externalPaymentId).toBe(event.externalPaymentId);
    const order = await createReservedOrder(userId, normalizeOrderInput({ idempotencyKey: randomUUID(), items: [{ productId, quantity: 1 }], shippingAddress: address }));
    const unbound = await beginPaymentAttempt(userId, order.id, 'qa_psp');
    await prisma.order.update({ where: { id: order.id }, data: { reservationExpiresAt: new Date(0) } });
    await expect(bindProviderPayment(unbound.id, 'qa_psp', randomUUID())).rejects.toMatchObject({ status: 409 });
  });
  it('does not bind the same provider payment to two orders', async () => {
    const first = await pendingPayment(); const second = await pendingPayment();
    const thirdOrder = await createReservedOrder(otherUserId, normalizeOrderInput({ idempotencyKey: randomUUID(), items: [{ productId, quantity: 1 }], shippingAddress: address }));
    const unbound = await beginPaymentAttempt(otherUserId, thirdOrder.id, 'qa_psp');
    await expect(bindProviderPayment(unbound.id, 'qa_psp', first.event.externalPaymentId)).rejects.toMatchObject({ status: 409 });
    expect(second.attempt.id).not.toBe(first.attempt.id);
  });
  it('retains ledger on deletion attempts and processes events while commerce is closed', async () => {
    const { order, event } = await pendingPayment();
    await expect(prisma.order.delete({ where: { id: order.id } })).rejects.toMatchObject({ code: 'P2003' });
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'false');
    await expect(beginPaymentAttempt(userId, order.id, 'qa_psp')).rejects.toMatchObject({ status: 503 });
    expect((await processVerifiedPaymentEvent(event)).result).toBe('APPLIED');
  });
});
