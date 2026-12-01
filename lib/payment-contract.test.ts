import { describe, expect, it } from 'vitest';
import { aedToMinorUnits, normalizeVerifiedPaymentEvent, paymentProvider } from './payment-contract';
const event = { provider: 'qa_psp', eventId: 'evt-1', attemptId: 'attempt-1', externalPaymentId: 'pi-1', kind: 'SUCCEEDED', amountMinor: 13000, currency: 'AED' };
describe('provider-neutral payment contract', () => {
  it('keeps AED major totals distinct from minor units', () => { expect(aedToMinorUnits(130)).toBe(13000); expect(aedToMinorUnits(500)).toBe(50000); });
  it.each([0, -1, 1.5, NaN, Infinity, 21_474_837])('rejects unsafe order totals %s', total => expect(() => aedToMinorUnits(total)).toThrow());
  it('normalizes only supported event fields, never raw card data', () => expect(normalizeVerifiedPaymentEvent({ ...event, cardNumber: 'should-not-survive' })).toEqual(event));
  it.each([{ amountMinor: -1 }, { amountMinor: 1.1 }, { amountMinor: 2_147_483_648 }, { currency: 'aed' }, { currency: 'AE' }, { provider: ' Bad' }, { eventId: 'x\n' }, { attemptId: '' }, { kind: 'REFUNDED' }])('rejects malformed input %o', change => expect(() => normalizeVerifiedPaymentEvent({ ...event, ...change })).toThrow());
  it('accepts alternate currency to record a rejected amount/currency mismatch', () => expect(normalizeVerifiedPaymentEvent({ ...event, currency: 'USD' }).currency).toBe('USD'));
  it.each(['QA', '', 'provider.example', 'x'.repeat(65)])('rejects unregistered identifier formats %s', value => expect(() => paymentProvider(value)).toThrow());
});
