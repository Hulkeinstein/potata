import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ transaction: vi.fn(), orderFirst: vi.fn(), orderClaim: vi.fn(), attemptFirst: vi.fn(), attemptFind: vi.fn(), attemptCreate: vi.fn(), attemptUpdate: vi.fn(), eventFind: vi.fn(), eventOutside: vi.fn(), eventCreate: vi.fn(), release: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { $transaction: mocks.transaction, paymentEvent: { findUnique: mocks.eventOutside } } }));
vi.mock('@/lib/order-service', () => ({ releaseInTransaction: mocks.release }));
import { beginPaymentAttempt, bindProviderPayment, processVerifiedPaymentEvent } from './payment-service';
const order = { id: 'order1', userId: 'user1', total: 130, currency: 'AED', status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: new Date('2099-01-01'), paymentAttempt: null };
const attempt = { id: 'attempt1', orderId: order.id, provider: 'qa_psp', externalPaymentId: 'pi-1', amountMinor: 13000, currency: 'AED', status: 'PENDING', order };
const event = { provider: 'qa_psp', eventId: 'evt-1', attemptId: attempt.id, externalPaymentId: 'pi-1', amountMinor: 13000, currency: 'AED', kind: 'SUCCEEDED' };
const tx = { $queryRaw: vi.fn(), userConsent: { findMany: vi.fn() }, order: { findFirst: mocks.orderFirst, updateMany: mocks.orderClaim }, paymentAttempt: { findFirst: mocks.attemptFirst, findUnique: mocks.attemptFind, create: mocks.attemptCreate, update: mocks.attemptUpdate }, paymentEvent: { findUnique: mocks.eventFind, create: mocks.eventCreate } };
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'true');
  tx.$queryRaw.mockImplementation(({ values }) => [{ id: values[0] }]); tx.userConsent.findMany.mockResolvedValue([]);
  mocks.transaction.mockImplementation(operation => operation(tx)); mocks.orderFirst.mockResolvedValue(order);
  mocks.attemptFind.mockResolvedValue(attempt); mocks.attemptCreate.mockImplementation(({ data }) => Promise.resolve({ id: attempt.id, ...data })); mocks.attemptUpdate.mockImplementation(({ data }) => Promise.resolve({ ...attempt, ...data }));
  mocks.eventFind.mockResolvedValue(null); mocks.orderClaim.mockResolvedValue({ count: 1 }); mocks.eventCreate.mockImplementation(({ data }) => Promise.resolve({ id: 'event1', ...data }));
});
afterEach(() => vi.unstubAllEnvs());
describe('payment attempt lifecycle', () => {
  it('creates a server amount snapshot in minor units', async () => {
    expect(await beginPaymentAttempt('user1', order.id, 'qa_psp')).toMatchObject({ amountMinor: 13000, currency: 'AED' });
    expect(tx.$queryRaw).toHaveBeenCalledBefore(tx.userConsent.findMany);
    expect(tx.userConsent.findMany).toHaveBeenCalledBefore(mocks.orderFirst);
    expect(mocks.orderFirst).toHaveBeenCalledWith({ where: { id: order.id, userId: 'user1' }, include: { paymentAttempt: true } });
  });
  it('blocks creation before any DB call when commerce is closed', async () => {
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'false'); await expect(beginPaymentAttempt('user1', order.id, 'qa_psp')).rejects.toMatchObject({ status: 503 }); expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it('does not replace an existing attempt or switch its provider', async () => {
    mocks.orderFirst.mockResolvedValue({ ...order, paymentAttempt: attempt });
    expect(await beginPaymentAttempt('user1', order.id, 'qa_psp')).toBe(attempt);
    await expect(beginPaymentAttempt('user1', order.id, 'other')).rejects.toMatchObject({ status: 409 }); expect(mocks.attemptCreate).not.toHaveBeenCalled();
  });
  it('refuses foreign and expired orders', async () => {
    mocks.orderFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...order, reservationExpiresAt: new Date(0) });
    await expect(beginPaymentAttempt('other', order.id, 'qa_psp')).rejects.toMatchObject({ status: 404 });
    await expect(beginPaymentAttempt('user1', order.id, 'qa_psp')).rejects.toMatchObject({ status: 409 });
  });
  it('binds a provider identifier once and rejects replacement', async () => {
    mocks.attemptFind.mockResolvedValueOnce({ ...attempt, externalPaymentId: null, status: 'CREATED' });
    expect(await bindProviderPayment(attempt.id, 'qa_psp', 'pi-1')).toMatchObject({ status: 'PENDING' });
    expect(await bindProviderPayment(attempt.id, 'qa_psp', 'pi-1')).toBe(attempt);
    await expect(bindProviderPayment(attempt.id, 'qa_psp', 'pi-2')).rejects.toMatchObject({ status: 409 });
  });
});
describe('verified payment state transitions', () => {
  it('atomically commits a live reservation without additional stock mutation', async () => {
    expect(await processVerifiedPaymentEvent(event)).toMatchObject({ result: 'APPLIED' });
    expect(mocks.orderClaim).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'PAID', reservationStatus: 'COMMITTED' } }));
    expect(mocks.attemptUpdate).toHaveBeenCalledWith({ where: { id: attempt.id }, data: { status: 'SUCCEEDED' } }); expect(mocks.release).not.toHaveBeenCalled();
  });
  it('processes definitive failures through the shared atomic reservation release', async () => {
    expect(await processVerifiedPaymentEvent({ ...event, kind: 'FAILED' })).toMatchObject({ result: 'APPLIED' });
    expect(mocks.release).toHaveBeenCalledWith(tx, order.id, undefined, 'CANCELLED', expect.any(Date));
    expect(mocks.orderClaim).not.toHaveBeenCalled();
  });
  it.each([{ amountMinor: 1 }, { currency: 'USD' }, { externalPaymentId: 'wrong' }])('rejects mismatched success and requires review %o', async change => {
    expect(await processVerifiedPaymentEvent({ ...event, ...change })).toMatchObject({ result: 'REJECTED' });
    expect(mocks.attemptUpdate).toHaveBeenCalledWith({ where: { id: attempt.id }, data: { status: 'REQUIRES_REVIEW', reviewReason: 'PAYMENT_DETAILS_MISMATCH' } });
    expect(mocks.orderClaim).not.toHaveBeenCalled(); expect(mocks.release).not.toHaveBeenCalled();
  });
  it('rejects order amount drift and preserves sanitized audit details', async () => {
    mocks.attemptFind.mockResolvedValue({ ...attempt, order: { ...order, total: 200 } });
    expect(await processVerifiedPaymentEvent(event)).toMatchObject({ result: 'REJECTED', externalPaymentId: 'pi-1', amountMinor: 13000, currency: 'AED' });
    expect(mocks.orderClaim).not.toHaveBeenCalled(); expect(mocks.release).not.toHaveBeenCalled();
  });
  it('requires review and releases expired reservation on late success', async () => {
    mocks.attemptFind.mockResolvedValue({ ...attempt, order: { ...order, reservationExpiresAt: new Date(0) } });
    expect(await processVerifiedPaymentEvent(event)).toMatchObject({ result: 'REVIEW' }); expect(mocks.release).toHaveBeenCalledWith(tx, order.id, undefined, 'EXPIRED', expect.any(Date)); expect(mocks.orderClaim).not.toHaveBeenCalled();
  });
  it('never resurrects a released order on a success after failure', async () => {
    mocks.attemptFind.mockResolvedValue({ ...attempt, status: 'FAILED', order: { ...order, status: 'CANCELLED', reservationStatus: 'RELEASED' } });
    expect(await processVerifiedPaymentEvent(event)).toMatchObject({ result: 'REVIEW' }); expect(mocks.release).not.toHaveBeenCalled(); expect(mocks.orderClaim).not.toHaveBeenCalled();
  });
  it('never automatically resolves a review or downgrades success', async () => {
    mocks.attemptFind.mockResolvedValueOnce({ ...attempt, status: 'REQUIRES_REVIEW' }).mockResolvedValueOnce({ ...attempt, status: 'SUCCEEDED' });
    expect(await processVerifiedPaymentEvent(event)).toMatchObject({ result: 'REVIEW' });
    expect(await processVerifiedPaymentEvent({ ...event, kind: 'FAILED' })).toMatchObject({ result: 'IGNORED' }); expect(mocks.attemptUpdate.mock.calls.every(([call]) => !('status' in call.data))).toBe(true); expect(mocks.release).not.toHaveBeenCalled();
  });
  it('replays an event without touching the attempt and rejects changed content', async () => {
    const saved = await processVerifiedPaymentEvent(event);
    mocks.eventFind.mockResolvedValue(saved); mocks.attemptFind.mockClear(); mocks.attemptUpdate.mockClear();
    expect(await processVerifiedPaymentEvent(event)).toBe(saved); expect(mocks.attemptFind).not.toHaveBeenCalled();
    await expect(processVerifiedPaymentEvent({ ...event, amountMinor: 1 })).rejects.toMatchObject({ code: 'PAYMENT_EVENT_CONFLICT' });
  });
  it('can reconcile events with commerce disabled', async () => { vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'false'); expect(await processVerifiedPaymentEvent(event)).toMatchObject({ result: 'APPLIED' }); });
  it('retries serialization conflicts with a bounded budget', async () => {
    mocks.transaction.mockRejectedValueOnce({ code: 'P2034' }).mockImplementation(operation => operation(tx));
    await processVerifiedPaymentEvent(event); expect(mocks.transaction).toHaveBeenCalledTimes(2);
    mocks.transaction.mockClear().mockRejectedValue({ code: 'P2034' }); mocks.eventOutside.mockResolvedValue(null);
    await expect(processVerifiedPaymentEvent({ ...event, eventId: 'other' })).rejects.toMatchObject({ code: 'PAYMENT_RETRY' }); expect(mocks.transaction).toHaveBeenCalledTimes(4);
  });
});
