import 'server-only';
import { createHash } from 'node:crypto';
import type { Prisma, PaymentReviewRecord } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parsePaymentReviewCommand, type PaymentReviewCommand, type PaymentReviewQuery, type PaymentReviewHistoryItem, type PaymentReviewQueueItem, type PaymentReviewList, type PaymentReviewDetail } from './payment-review-contract';

export class PaymentReviewServiceError extends Error {
  constructor(message: string, readonly status = 409, readonly code = 'PAYMENT_REVIEW_CONFLICT') { super(message); }
}
const flagged: Prisma.PaymentAttemptWhereInput = { OR: [{ status: 'REQUIRES_REVIEW' }, { reviewReason: { not: null } }, { events: { some: { result: { in: ['REVIEW', 'REJECTED'] } } } }] };
const eventSelect = { id: true, eventId: true, externalPaymentId: true, amountMinor: true, currency: true, kind: true, result: true, createdAt: true } as const;
const queueSelect = { id: true, orderId: true, provider: true, externalPaymentId: true, amountMinor: true, currency: true, status: true, reviewReason: true, reviewStatus: true, reviewRevision: true, updatedAt: true, order: { select: { status: true, reservationStatus: true } }, events: { select: eventSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } } satisfies Prisma.PaymentAttemptSelect;
type QueueRow = Prisma.PaymentAttemptGetPayload<{ select: typeof queueSelect }>;
function queueItem(row: QueueRow): PaymentReviewQueueItem {
  const { events, updatedAt, ...item } = row;
  const last = events[0];
  return { ...item, updatedAt: updatedAt.toISOString(), lastEvent: last ? { id: last.id, eventId: last.eventId, kind: last.kind, result: last.result, createdAt: last.createdAt.toISOString() } : null };
}
function historyItem(row: PaymentReviewRecord): PaymentReviewHistoryItem {
  return { id: row.id, actorName: row.actorName, disposition: row.disposition, previousStatus: row.previousStatus, note: row.note, reference: row.reference, expectedRevision: row.expectedRevision, createdAt: row.createdAt.toISOString(), paymentStatus: row.paymentStatus, orderStatus: row.orderStatus, reservationStatus: row.reservationStatus, reviewReason: row.reviewReason };
}
function queryWhere(input: PaymentReviewQuery): Prisma.PaymentAttemptWhereInput {
  const status: Prisma.PaymentAttemptWhereInput = input.status === 'ALL' ? {} : input.status === 'OPEN' ? { reviewStatus: { in: ['OPEN', 'IN_PROGRESS'] } } : { reviewStatus: input.status };
  const search: Prisma.PaymentAttemptWhereInput = input.query ? { OR: [{ id: { contains: input.query, mode: 'insensitive' } }, { orderId: { contains: input.query, mode: 'insensitive' } }, { provider: { contains: input.query, mode: 'insensitive' } }, { externalPaymentId: { contains: input.query, mode: 'insensitive' } }, { events: { some: { eventId: { contains: input.query, mode: 'insensitive' } } } }] } : {};
  return { AND: [flagged, status, search] };
}
export async function listPaymentReviews(input: PaymentReviewQuery): Promise<PaymentReviewList> {
  const where = queryWhere(input);
  const [rows, total] = await prisma.$transaction([
    prisma.paymentAttempt.findMany({ where, select: queueSelect, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 25, skip: (input.page - 1) * 25 }),
    prisma.paymentAttempt.count({ where }),
  ], { isolationLevel: 'RepeatableRead' });
  return { items: rows.map(queueItem), total, page: input.page, pageSize: 25 };
}
function cursor(value: string | undefined): string | undefined {
  if (value && (value.length > 128 || /[\u0000-\u001f\u007f]/.test(value))) throw new PaymentReviewServiceError('Invalid history cursor.', 400, 'INVALID_CURSOR');
  return value;
}
export async function getPaymentReviewDetail(attemptId: string, cursors: { eventCursor?: string; historyCursor?: string } = {}): Promise<PaymentReviewDetail | null> {
  const eventCursor = cursor(cursors.eventCursor); const historyCursor = cursor(cursors.historyCursor);
  return prisma.$transaction(async tx => {
    const row = await tx.paymentAttempt.findFirst({ where: { id: attemptId, AND: [flagged] }, select: queueSelect });
    if (!row) return null;
    // A cursor must belong to this attempt. Never leak another case's history boundary.
    if (eventCursor && !(await tx.paymentEvent.findFirst({ where: { id: eventCursor, attemptId }, select: { id: true } }))) throw new PaymentReviewServiceError('Invalid event cursor.', 400, 'INVALID_CURSOR');
    if (historyCursor && !(await tx.paymentReviewRecord.findFirst({ where: { id: historyCursor, attemptId }, select: { id: true } }))) throw new PaymentReviewServiceError('Invalid history cursor.', 400, 'INVALID_CURSOR');
    const [events, records] = await Promise.all([
      tx.paymentEvent.findMany({ where: { attemptId }, select: eventSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 26, ...(eventCursor ? { cursor: { id: eventCursor }, skip: 1 } : {}) }),
      tx.paymentReviewRecord.findMany({ where: { attemptId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 26, ...(historyCursor ? { cursor: { id: historyCursor }, skip: 1 } : {}) }),
    ]);
    const eventItems = events.slice(0, 25); const historyItems = records.slice(0, 25);
    return { attempt: queueItem(row), events: { items: eventItems.map(event => ({ ...event, createdAt: event.createdAt.toISOString() })), nextCursor: events.length > 25 ? eventItems.at(-1)!.id : null }, history: { items: historyItems.map(historyItem), nextCursor: records.length > 25 ? historyItems.at(-1)!.id : null } };
  }, { isolationLevel: 'RepeatableRead' });
}
const errorCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? error.code : undefined;
function requestHash(input: PaymentReviewCommand): string { return createHash('sha256').update(JSON.stringify(input)).digest('hex'); }
function replay(record: PaymentReviewRecord, hash: string): PaymentReviewHistoryItem {
  if (record.requestHash !== hash) throw new PaymentReviewServiceError('The retry key has different content.', 409, 'REVIEW_KEY_CONFLICT');
  return historyItem(record);
}
export async function recordPaymentReview(actorId: string, raw: PaymentReviewCommand): Promise<PaymentReviewHistoryItem> {
  const command = parsePaymentReviewCommand(raw); const hash = requestHash(command);
  for (let retry = 0; retry < 4; retry++) {
    try {
      return await prisma.$transaction(async tx => {
        const previous = await tx.paymentReviewRecord.findUnique({ where: { actorId_idempotencyKey: { actorId, idempotencyKey: command.idempotencyKey } } });
        if (previous) return replay(previous, hash);
        const [attempt, actor] = await Promise.all([
          tx.paymentAttempt.findFirst({ where: { id: command.attemptId, AND: [flagged] }, include: { order: { select: { status: true, reservationStatus: true } } } }),
          tx.user.findUnique({ where: { id: actorId }, select: { name: true } }),
        ]);
        if (!attempt) throw new PaymentReviewServiceError('Review case not found.', 404, 'REVIEW_NOT_FOUND');
        if (!actor) throw new PaymentReviewServiceError('Reviewer not found.', 403, 'REVIEWER_NOT_FOUND');
        if (attempt.reviewRevision !== command.expectedRevision) throw new PaymentReviewServiceError('New payment information is available. Reload before recording.', 409, 'REVIEW_STALE');
        const claimed = await tx.paymentAttempt.updateMany({ where: { id: attempt.id, reviewRevision: command.expectedRevision }, data: { reviewStatus: command.disposition, reviewRevision: { increment: 1 } } });
        if (claimed.count !== 1) throw new PaymentReviewServiceError('Reload the review case.', 409, 'REVIEW_STALE');
        const record = await tx.paymentReviewRecord.create({ data: { attemptId: attempt.id, actorId, actorName: actor.name, disposition: command.disposition, previousStatus: attempt.reviewStatus, note: command.note, reference: command.reference ?? null, expectedRevision: command.expectedRevision, idempotencyKey: command.idempotencyKey, requestHash: hash, paymentStatus: attempt.status, orderStatus: attempt.order.status, reservationStatus: attempt.order.reservationStatus, reviewReason: attempt.reviewReason } });
        return historyItem(record);
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (errorCode(error) === 'P2034' && retry < 3) continue;
      if (errorCode(error) === 'P2002' || errorCode(error) === 'P2034') {
        const existing = await prisma.paymentReviewRecord.findUnique({ where: { actorId_idempotencyKey: { actorId, idempotencyKey: command.idempotencyKey } } });
        if (existing) return replay(existing, hash);
        throw new PaymentReviewServiceError('Retry the same review request.', 409, 'REVIEW_RETRY');
      }
      throw error;
    }
  }
  throw new PaymentReviewServiceError('Retry the same review request.', 409, 'REVIEW_RETRY');
}
