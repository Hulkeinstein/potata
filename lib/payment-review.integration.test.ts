/** Disposable localhost database only; no payment provider call is made. */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from './prisma';
import { normalizeOrderInput } from './order-contract';
import { createReservedOrder } from './order-service';
import { beginPaymentAttempt, bindProviderPayment, processVerifiedPaymentEvent } from './payment-service';
import { getPaymentReviewDetail, listPaymentReviews, recordPaymentReview } from './payment-review-service';
import { parsePaymentReviewQuery } from './payment-review-contract';
const enabled = process.env.RUN_PAYMENT_REVIEW_INTEGRATION === '1'
  || (process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true');
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const loopback = ['127.0.0.1', 'localhost'].includes(url.hostname) && ['postgres:', 'postgresql:'].includes(url.protocol);
  const isolatedLocal = loopback && url.port === '55439' && ['/potata_review_test_final'].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true'
    && url.port === '5432' && url.pathname === '/test';
  if (!isolatedLocal && !githubTestDatabase) throw new Error('Commerce integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.');
}
let actorId: string; let buyerId: string; let productId: string; let variantId: string; let attemptId: string; let orderId: string;
let event: { provider: string; eventId: string; attemptId: string; externalPaymentId: string; amountMinor: number; currency: string; kind: string };
const command = (revision: number, disposition: 'OPEN' | 'IN_PROGRESS' | 'REVIEWED' = 'REVIEWED', key = randomUUID()) => ({ attemptId, disposition, note: 'Compared provider payment and order records', reference: 'provider-case-123', expectedRevision: revision, idempotencyKey: key });
const state = async () => ({ order: await prisma.order.findUniqueOrThrow({ where: { id: orderId } }), attempt: await prisma.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId } }), variant: await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } }) });
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'true'); vi.stubEnv('ORDER_RESERVATION_TTL_MINUTES', '15');
  const suffix = randomUUID();
  const actor = await prisma.user.create({ data: { email: `review-admin-${suffix}@example.test`, name: 'Original Admin' } }); actorId = actor.id;
  const buyer = await prisma.user.create({ data: { email: `review-buyer-${suffix}@example.test`, name: 'Buyer Private' } }); buyerId = buyer.id;
  productId = suffix;
  const product = await prisma.product.create({ data: { id: productId, name: 'QA', brand: 'QA', category: 'Top', price: 100, imageUrl: '/qa.jpg', variants: { create: { stock: 5 } } }, include: { variants: true } }); variantId = product.variants[0].id;
  const order = await createReservedOrder(buyerId, normalizeOrderInput({ items: [{ productId, quantity: 1 }], idempotencyKey: randomUUID(), shippingAddress: { recipientName: 'Private Buyer', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'Private building 123' } })); orderId = order.id;
  const attempt = await beginPaymentAttempt(buyerId, orderId, 'qa_psp'); attemptId = attempt.id;
  const externalPaymentId = randomUUID(); await bindProviderPayment(attemptId, 'qa_psp', externalPaymentId);
  event = { provider: 'qa_psp', eventId: randomUUID(), attemptId, externalPaymentId, amountMinor: 1, currency: 'AED', kind: 'SUCCEEDED' };
  await processVerifiedPaymentEvent(event); // creates a genuinely flagged mismatch case
});
afterEach(async () => {
  vi.unstubAllEnvs(); if (!enabled) return;
  await prisma.paymentReviewRecord.deleteMany({ where: { attemptId } });
  await prisma.paymentEvent.deleteMany({ where: { attemptId } });
  await prisma.paymentAttempt.deleteMany({ where: { id: attemptId } });
  await prisma.order.deleteMany({ where: { id: orderId } });
  await prisma.product.deleteMany({ where: { id: productId } });
  await prisma.user.deleteMany({ where: { id: { in: [actorId, buyerId] } } });
});
describe.skipIf(!enabled)('admin payment reviews against isolated PostgreSQL', () => {
  it('lists active flagged cases and never returns customer or request secrets', async () => {
    const list = await listPaymentReviews(parsePaymentReviewQuery(new URLSearchParams({ q: orderId })));
    expect(list.total).toBe(1); expect(list.items[0]).toMatchObject({ id: attemptId, reviewStatus: 'OPEN', reviewRevision: 2 });
    const detail = await getPaymentReviewDetail(attemptId);
    expect(detail?.events.items[0]).toMatchObject({ result: 'REJECTED', amountMinor: 1 });
    const serialized = JSON.stringify(detail);
    expect(serialized).not.toContain('Private Buyer'); expect(serialized).not.toContain('Private building'); expect(serialized).not.toContain('requestHash'); expect(serialized).not.toContain('passwordHash');
  });
  it('records a review snapshot without touching order, payment, or inventory', async () => {
    const before = await state();
    const record = await recordPaymentReview(actorId, command(before.attempt.reviewRevision));
    const after = await state();
    expect(after.order).toEqual(before.order); expect(after.variant).toEqual(before.variant);
    expect(after.attempt.status).toBe(before.attempt.status); expect(after.attempt.reviewReason).toBe(before.attempt.reviewReason);
    expect(record).toMatchObject({ actorName: 'Original Admin', paymentStatus: 'REQUIRES_REVIEW', orderStatus: 'PENDING', reservationStatus: 'ACTIVE', disposition: 'REVIEWED' });
    expect((await listPaymentReviews(parsePaymentReviewQuery(new URLSearchParams({ q: orderId })))).total).toBe(0);
    expect((await listPaymentReviews(parsePaymentReviewQuery(new URLSearchParams({ q: orderId, status: 'REVIEWED' })))).total).toBe(1);
  });
  it('same-key concurrency adds one immutable record and changed payload conflicts', async () => {
    const input = command(2);
    const records = await Promise.all([recordPaymentReview(actorId, input), recordPaymentReview(actorId, input)]);
    expect(records[0].id).toBe(records[1].id);
    expect(await prisma.paymentReviewRecord.count({ where: { attemptId } })).toBe(1);
    await expect(recordPaymentReview(actorId, { ...input, note: 'Changed content under the same key' })).rejects.toMatchObject({ code: 'REVIEW_KEY_CONFLICT' });
  });
  it('concurrent different reviews cannot overwrite a newer observation', async () => {
    const results = await Promise.allSettled([recordPaymentReview(actorId, command(2)), recordPaymentReview(actorId, command(2, 'IN_PROGRESS'))]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.paymentReviewRecord.count({ where: { attemptId } })).toBe(1);
  });
  it('a new relevant event reopens reviewed case and rejects stale review writes', async () => {
    await recordPaymentReview(actorId, command(2));
    const input = command(3);
    await processVerifiedPaymentEvent({ ...event, eventId: randomUUID(), amountMinor: 2 });
    const current = await prisma.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    expect(current.reviewStatus).toBe('OPEN'); expect(current.reviewRevision).toBe(4);
    await expect(recordPaymentReview(actorId, input)).rejects.toMatchObject({ code: 'REVIEW_STALE' });
    expect((await listPaymentReviews(parsePaymentReviewQuery(new URLSearchParams({ q: orderId })))).total).toBe(1);
  });
  it('a duplicate event does not reopen an already reviewed case', async () => {
    const input = command(2); await recordPaymentReview(actorId, input);
    await processVerifiedPaymentEvent(event);
    expect(await prisma.paymentAttempt.findUnique({ where: { id: attemptId } })).toMatchObject({ reviewStatus: 'REVIEWED', reviewRevision: 3 });
    expect((await recordPaymentReview(actorId, input)).expectedRevision).toBe(2); // replay still works after original revision advanced
  });
  it('preserves actor name and prior notes after profile and later review changes', async () => {
    const first = await recordPaymentReview(actorId, command(2, 'IN_PROGRESS'));
    await prisma.user.update({ where: { id: actorId }, data: { name: 'Renamed Admin' } });
    await recordPaymentReview(actorId, { ...command(3), note: 'Second observation is kept separately' });
    const history = (await getPaymentReviewDetail(attemptId))!.history.items;
    expect(history).toHaveLength(2); expect(history.find(record => record.id === first.id)?.actorName).toBe('Original Admin');
    await expect(prisma.paymentAttempt.delete({ where: { id: attemptId } })).rejects.toMatchObject({ code: 'P2003' });
  });
  it('cursor pagination is bounded and scoped to its case', async () => {
    for (let index = 0; index < 27; index++) await recordPaymentReview(actorId, command(2 + index, 'IN_PROGRESS'));
    const first = (await getPaymentReviewDetail(attemptId))!;
    expect(first.history.items).toHaveLength(25); expect(first.history.nextCursor).toBeTruthy();
    const second = (await getPaymentReviewDetail(attemptId, { historyCursor: first.history.nextCursor! }))!;
    expect(second.history.items).toHaveLength(2); expect(second.history.items.every(item => !first.history.items.some(previous => previous.id === item.id))).toBe(true);
    await expect(getPaymentReviewDetail(attemptId, { eventCursor: 'not-in-this-case' })).rejects.toMatchObject({ code: 'INVALID_CURSOR' });
  });
  it('invalidates a previously loaded review when order expiry changes the financial snapshot', async () => {
    const { expireOrderReservations } = await import('./order-service');
    await prisma.order.update({ where: { id: orderId }, data: { reservationExpiresAt: new Date(0) } });
    await expireOrderReservations();
    await expect(recordPaymentReview(actorId, command(2))).rejects.toMatchObject({ code: 'REVIEW_STALE' });
    expect((await state()).attempt.reviewRevision).toBe(3);
  });
  it('retains succeeded review flags and advances revision for ignored terminal events', async () => {
    // Represents a successful payment followed by a mismatched extra success notification.
    await prisma.paymentAttempt.update({ where: { id: attemptId }, data: { status: 'SUCCEEDED' } });
    await prisma.order.update({ where: { id: orderId }, data: { status: 'PAID', reservationStatus: 'COMMITTED' } });
    expect((await listPaymentReviews(parsePaymentReviewQuery(new URLSearchParams({ q: orderId })))).total).toBe(1);
    await recordPaymentReview(actorId, command(2));
    await processVerifiedPaymentEvent({ ...event, eventId: randomUUID(), amountMinor: 13000, kind: 'FAILED' });
    expect(await prisma.paymentAttempt.findUnique({ where: { id: attemptId } })).toMatchObject({ status: 'SUCCEEDED', reviewStatus: 'REVIEWED', reviewRevision: 4 });
    await expect(recordPaymentReview(actorId, command(3))).rejects.toMatchObject({ code: 'REVIEW_STALE' });
  });
  it('records concurrent event/review outcomes without losing reopened status', async () => {
    await Promise.allSettled([recordPaymentReview(actorId, command(2)), processVerifiedPaymentEvent({ ...event, eventId: randomUUID(), amountMinor: 3 })]);
    expect(await prisma.paymentAttempt.findUnique({ where: { id: attemptId } })).toMatchObject({ reviewStatus: 'OPEN' });
    expect(await prisma.paymentReviewRecord.count({ where: { attemptId } })).toBeLessThanOrEqual(1);
  });
});
