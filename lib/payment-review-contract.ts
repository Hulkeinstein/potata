export const PAYMENT_REVIEW_STATUSES = ['OPEN', 'IN_PROGRESS', 'REVIEWED'] as const;
export type PaymentReviewStatus = typeof PAYMENT_REVIEW_STATUSES[number];
export type PaymentReviewQuery = { status: PaymentReviewStatus | 'ALL'; query: string; page: number; pageSize: number };
export type PaymentReviewCommand = { attemptId: string; disposition: PaymentReviewStatus; note: string; reference?: string; expectedRevision: number; idempotencyKey: string };
export class PaymentReviewInputError extends Error {}
function text(value: unknown, min: number, max: number, multiline = false): string {
  if (typeof value !== 'string') throw new PaymentReviewInputError('Invalid review field.');
  const result = value.trim();
  if (result.length < min || result.length > max || (multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(result)) throw new PaymentReviewInputError('Invalid review field.');
  return result;
}
export function parsePaymentReviewQuery(params: URLSearchParams): PaymentReviewQuery {
  const status = params.get('status');
  const rawPage = params.get('page') ?? '1';
  const page = /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  return { status: status && [...PAYMENT_REVIEW_STATUSES, 'ALL'].includes(status) ? status as PaymentReviewQuery['status'] : 'OPEN', query: (params.get('q') ?? '').trim().slice(0, 100), page: Number.isSafeInteger(page) && page > 0 ? Math.min(page, 10000) : 1, pageSize: 25 };
}
export function parsePaymentReviewCommand(raw: unknown): PaymentReviewCommand {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new PaymentReviewInputError('Invalid review.');
  const value = raw as Record<string, unknown>;
  if (!PAYMENT_REVIEW_STATUSES.includes(value.disposition as PaymentReviewStatus) || !Number.isSafeInteger(value.expectedRevision) || (value.expectedRevision as number) < 0 || (value.expectedRevision as number) > 2_147_483_646) throw new PaymentReviewInputError('Invalid review revision or disposition.');
  const idempotencyKey = text(value.idempotencyKey, 16, 128);
  if (!/^[A-Za-z0-9_-]+$/.test(idempotencyKey)) throw new PaymentReviewInputError('Invalid retry key.');
  const reference = value.reference === undefined ? '' : text(value.reference, 0, 200);
  return { attemptId: text(value.attemptId, 1, 128), disposition: value.disposition as PaymentReviewStatus, note: text(value.note, 10, 1000, true), ...(reference ? { reference } : {}), expectedRevision: value.expectedRevision as number, idempotencyKey };
}
export type PaymentReviewHistoryItem = { id: string; actorName: string; disposition: PaymentReviewStatus; previousStatus: PaymentReviewStatus; note: string; reference: string | null; expectedRevision: number; createdAt: string; paymentStatus: string; orderStatus: string; reservationStatus: string; reviewReason: string | null };
export type PaymentReviewEventItem = { id: string; eventId: string; externalPaymentId: string; amountMinor: number; currency: string; kind: string; result: string; createdAt: string };
export type PaymentReviewQueueItem = { id: string; orderId: string; provider: string; externalPaymentId: string | null; amountMinor: number; currency: string; status: string; reviewReason: string | null; reviewStatus: PaymentReviewStatus; reviewRevision: number; updatedAt: string; order: { status: string; reservationStatus: string }; lastEvent: { id: string; eventId: string; kind: string; result: string; createdAt: string } | null };
export type PaymentReviewList = { items: PaymentReviewQueueItem[]; total: number; page: number; pageSize: number };
export type PaymentReviewDetail = { attempt: PaymentReviewQueueItem; events: { items: PaymentReviewEventItem[]; nextCursor: string | null }; history: { items: PaymentReviewHistoryItem[]; nextCursor: string | null } };
