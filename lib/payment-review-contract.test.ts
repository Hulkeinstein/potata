import { describe, expect, it } from 'vitest';
import { parsePaymentReviewCommand, parsePaymentReviewQuery } from './payment-review-contract';
const input = { attemptId: 'attempt1', disposition: 'REVIEWED', note: 'Verified against provider record', expectedRevision: 0, idempotencyKey: 'review-request-key-123' };
describe('review command boundaries', () => {
  it('normalizes only observation fields and ignores actor or financial state claims', () => {
    expect(parsePaymentReviewCommand({ ...input, actorId: 'attacker', status: 'SUCCEEDED', stock: 99, reference: ' ref-123 ' })).toEqual({ ...input, reference: 'ref-123' });
  });
  it.each([{ note: 'short' }, { note: 'has a bad\u0000control' }, { reference: 'x'.repeat(201) }, { expectedRevision: -1 }, { expectedRevision: 1.2 }, { disposition: 'PAID' }, { idempotencyKey: 'short' }])('rejects invalid review %o', change => {
    expect(() => parsePaymentReviewCommand({ ...input, ...change })).toThrow();
  });
  it('bounds pagination/search and keeps the safe default active queue', () => {
    expect(parsePaymentReviewQuery(new URLSearchParams('status=SUCCEEDED&page=-1'))).toEqual({ status: 'OPEN', query: '', page: 1, pageSize: 25 });
    expect(parsePaymentReviewQuery(new URLSearchParams({ q: 'x'.repeat(101), page: '99999999999', status: 'REVIEWED' }))).toEqual({ status: 'REVIEWED', query: 'x'.repeat(100), page: 10000, pageSize: 25 });
  });
});
