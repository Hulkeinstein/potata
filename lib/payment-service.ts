import 'server-only';
import { createHash } from 'node:crypto';
import type { PaymentAttempt, PaymentEvent, PaymentEventResult, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { isWriteConflict, lockMembers, MemberWriteError } from '@/lib/member-write';
import { releaseInTransaction } from '@/lib/order-service';
import { aedToMinorUnits, normalizeVerifiedPaymentEvent, paymentIdentifier, paymentProvider, type VerifiedPaymentEvent } from './payment-contract';

export class PaymentServiceError extends Error {
  constructor(message: string, readonly status = 409, readonly code = 'PAYMENT_CONFLICT') { super(message); }
}
const dbCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? error.code : undefined;
async function serializable<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try { return await prisma.$transaction(operation, { isolationLevel: 'Serializable' }); }
    catch (error) { if (!isWriteConflict(error) || attempt === 3) throw error; }
  }
  throw new PaymentServiceError('Retry the same payment request.', 409, 'PAYMENT_RETRY');
}
function requireProvider(attempt: PaymentAttempt, provider: string): PaymentAttempt {
  if (attempt.provider !== provider) throw new PaymentServiceError('The order already uses a different provider.');
  return attempt;
}
function live(order: { status: string; reservationStatus: string; reservationExpiresAt: Date | null }, now: Date): boolean {
  return order.status === 'PENDING' && order.reservationStatus === 'ACTIVE' && !!order.reservationExpiresAt && order.reservationExpiresAt > now;
}
function rethrowPaymentStartError(error: unknown): never {
  if (error instanceof MemberWriteError) throw new PaymentServiceError(error.message, error.status, error.code);
  if (isWriteConflict(error)) throw new PaymentServiceError('Retry the same payment request.', 409, 'PAYMENT_RETRY');
  throw error;
}
/** Internal server entry point. A future adapter must use attempt.id as its provider idempotency key.
 * One immutable attempt per order; never create another charge after an ambiguous response. */
export async function beginPaymentAttempt(userId: string, orderId: string, rawProvider: string) {
  paymentIdentifier(userId, 128); paymentIdentifier(orderId, 128);
  const provider = paymentProvider(rawProvider);
  if (process.env.COMMERCE_ORDERS_ENABLED !== 'true') throw new PaymentServiceError('Payments are unavailable.', 503, 'PAYMENT_UNAVAILABLE');
  try {
    return await serializable(async tx => {
      await lockMembers(tx, { self: userId });
      const order = await tx.order.findFirst({ where: { id: orderId, userId }, include: { paymentAttempt: true } });
      if (!order) throw new PaymentServiceError('Order not found.', 404, 'ORDER_NOT_FOUND');
      if (order.paymentAttempt) return requireProvider(order.paymentAttempt, provider);
      if (!live(order, new Date()) || order.currency !== 'AED') throw new PaymentServiceError('This order cannot start a payment.');
      return tx.paymentAttempt.create({ data: { orderId: order.id, provider, amountMinor: aedToMinorUnits(order.total), currency: 'AED' } });
    });
  } catch (error) {
    if (dbCode(error) !== 'P2002') rethrowPaymentStartError(error);
    return serializable(async tx => {
      await lockMembers(tx, { self: userId });
      const attempt = await tx.paymentAttempt.findFirst({ where: { orderId, order: { userId } } });
      if (attempt) return requireProvider(attempt, provider);
      throw new PaymentServiceError('Retry the same payment request.', 409, 'PAYMENT_RETRY');
    }).catch(rethrowPaymentStartError);
  }
}
/** Bind only a provider-verified session/intent identifier returned to the server. */
export async function bindProviderPayment(attemptId: string, rawProvider: string, rawExternalId: string) {
  paymentIdentifier(attemptId, 128);
  const provider = paymentProvider(rawProvider); const externalPaymentId = paymentIdentifier(rawExternalId);
  try {
    return await serializable(async tx => {
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId }, include: { order: true } });
      if (!attempt) throw new PaymentServiceError('Payment not found.', 404, 'PAYMENT_NOT_FOUND');
      requireProvider(attempt, provider);
      if (attempt.externalPaymentId === externalPaymentId) return attempt;
      if (attempt.externalPaymentId || attempt.status !== 'CREATED' || !live(attempt.order, new Date())) throw new PaymentServiceError('Payment binding is no longer available.');
      return tx.paymentAttempt.update({ where: { id: attempt.id }, data: { externalPaymentId, status: 'PENDING', reviewStatus: 'OPEN', reviewRevision: { increment: 1 } } });
    });
  } catch (error) {
    if (dbCode(error) === 'P2002') throw new PaymentServiceError('Provider payment is already bound.');
    if (dbCode(error) === 'P2034') throw new PaymentServiceError('Retry the same payment request.', 409, 'PAYMENT_RETRY');
    throw error;
  }
}
function eventHash(event: VerifiedPaymentEvent): string { return createHash('sha256').update(JSON.stringify(event)).digest('hex'); }
function eventReplay(event: PaymentEvent, hash: string): PaymentEvent {
  if (event.requestHash !== hash) throw new PaymentServiceError('The event identifier has different content.', 409, 'PAYMENT_EVENT_CONFLICT');
  return event;
}
/** ONLY call after the chosen provider adapter has verified signature, account, environment,
 * and authoritative terminal state against the raw request. Normalization is NOT verification.
 * No public webhook or test provider is wired to this function. No raw card/PII payload is stored. */
export async function processVerifiedPaymentEvent(rawEvent: unknown) {
  const event = normalizeVerifiedPaymentEvent(rawEvent); const hash = eventHash(event);
  try {
    return await serializable(async tx => {
      const existing = await tx.paymentEvent.findUnique({ where: { provider_eventId: { provider: event.provider, eventId: event.eventId } } });
      if (existing) return eventReplay(existing, hash);
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: event.attemptId }, include: { order: true } });
      if (!attempt || attempt.provider !== event.provider) throw new PaymentServiceError('Payment not found.', 404, 'PAYMENT_NOT_FOUND');
      const now = new Date();
      let result: PaymentEventResult;
      const orderAmountMinor = attempt.order.total * 100;
      const matches = attempt.externalPaymentId === event.externalPaymentId && attempt.amountMinor === event.amountMinor && attempt.currency === event.currency
        && attempt.order.currency === attempt.currency && Number.isSafeInteger(attempt.order.total) && attempt.order.total > 0
        && Number.isSafeInteger(orderAmountMinor) && orderAmountMinor <= 2_147_483_647 && orderAmountMinor === attempt.amountMinor;
      if (!matches) {
        result = 'REJECTED';
        if (event.kind === 'SUCCEEDED') await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { ...(attempt.status === 'SUCCEEDED' ? {} : { status: 'REQUIRES_REVIEW' }), reviewReason: 'PAYMENT_DETAILS_MISMATCH' } });
      } else if (attempt.status === 'SUCCEEDED') {
        result = 'IGNORED'; // Terminal success is never downgraded by failure/cancel events.
      } else if (attempt.status === 'REQUIRES_REVIEW') {
        result = 'REVIEW'; // Only a future explicit reconciliation workflow can resolve this.
      } else if (event.kind === 'SUCCEEDED') {
        if ((attempt.status === 'CREATED' || attempt.status === 'PENDING') && live(attempt.order, now)) {
          const claimed = await tx.order.updateMany({ where: { id: attempt.orderId, status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: { gt: now } }, data: { status: 'PAID', reservationStatus: 'COMMITTED' } });
          if (claimed.count !== 1) throw new PaymentServiceError('Retry the same event.', 409, 'PAYMENT_RETRY');
          await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: 'SUCCEEDED' } });
          result = 'APPLIED';
        } else {
          // A late capture must never resurrect a cancelled order or re-reserve sold stock.
          if (attempt.order.status === 'PENDING' && attempt.order.reservationStatus === 'ACTIVE' && attempt.order.reservationExpiresAt && attempt.order.reservationExpiresAt <= now) {
            await releaseInTransaction(tx, attempt.orderId, undefined, 'EXPIRED', now);
          }
          await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: 'REQUIRES_REVIEW', reviewReason: 'LATE_OR_TERMINAL_SUCCESS' } });
          result = 'REVIEW';
        }
      } else if (attempt.status === 'FAILED' || attempt.status === 'CANCELLED') {
        result = 'IGNORED';
      } else if (attempt.order.status === 'PENDING' && attempt.order.reservationStatus === 'ACTIVE') {
        // These kinds must mean definitive provider termination, NOT a recoverable card decline.
        await releaseInTransaction(tx, attempt.orderId, undefined, 'CANCELLED', now);
        await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: event.kind } });
        result = 'APPLIED';
      } else if (attempt.order.status === 'CANCELLED' && attempt.order.reservationStatus === 'RELEASED') {
        await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: event.kind } });
        result = 'APPLIED';
      } else {
        await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: 'REQUIRES_REVIEW', reviewReason: 'INCONSISTENT_ORDER_STATE' } });
        result = 'REVIEW';
      }
      // Every new event invalidates a loaded financial snapshot. Only relevant
      // exceptions reopen a completed observation; exact replay returns above.
      await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { reviewRevision: { increment: 1 }, ...((result === 'REVIEW' || result === 'REJECTED') ? { reviewStatus: 'OPEN' } : {}) } });
      return tx.paymentEvent.create({ data: { attemptId: attempt.id, provider: event.provider, eventId: event.eventId, externalPaymentId: event.externalPaymentId, amountMinor: event.amountMinor, currency: event.currency, requestHash: hash, kind: event.kind, result } });
    });
  } catch (error) {
    if (dbCode(error) === 'P2002' || dbCode(error) === 'P2034') {
      const existing = await prisma.paymentEvent.findUnique({ where: { provider_eventId: { provider: event.provider, eventId: event.eventId } } });
      if (existing) return eventReplay(existing, hash);
      throw new PaymentServiceError('Retry the same event.', 409, 'PAYMENT_RETRY');
    }
    throw error;
  }
}
