import { describe, expect, it } from 'vitest';
import { normalizeOrderInput, OrderInputError } from './order-contract';
const address = { recipientName: ' QA User ', phone: '+971 (50) 123-4567', countryCode: 'AE', emirate: 'Dubai', addressLine1: ' Test building ', addressLine2: ' ' };
const input = { items: [{ productId: 'p1', quantity: 1 }], idempotencyKey: 'request-key-123456', shippingAddress: address };
describe('order normalization', () => {
  it('canonicalizes merge/order/address so equivalent requests share a hash', () => {
    const normalized = normalizeOrderInput({ ...input, items: [{ productId: 'p2', quantity: 2 }, { productId: 'p1', quantity: 1 }, { productId: 'p1', quantity: 2 }] });
    expect(normalized.items).toEqual([{ productId: 'p1', quantity: 3, size: '', color: '' }, { productId: 'p2', quantity: 2, size: '', color: '' }]);
    expect(normalized.shippingAddress).toEqual({ recipientName: 'QA User', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'Test building' });
  });
  it.each([null, [], {}, { ...input, idempotencyKey: 'short' }, { ...input, idempotencyKey: 'x'.repeat(129) }, { ...input, idempotencyKey: 'invalid key 1234567' }, { ...input, items: [] }, { ...input, items: Array(101).fill({ productId: 'p', quantity: 1 }) }, { ...input, items: [{ productId: 'p', quantity: Number.MAX_SAFE_INTEGER }] }, { ...input, items: [{ productId: 'p', quantity: 1.1 }] }, { ...input, items: [{ productId: 'p', quantity: 1, size: null }] }, { ...input, items: [{ productId: 'p\u0000x', quantity: 1 }] }, { ...input, items: [{ productId: 'p', quantity: 600 }, { productId: 'p', quantity: 600 }] }])('rejects malformed input %#', value => {
    expect(() => normalizeOrderInput(value)).toThrow(OrderInputError);
  });
  it.each([{ countryCode: 'KR' }, { phone: '0501234567' }, { phone: '+9715012345' }, { emirate: 'Unknown' }, { recipientName: 'x' }, { addressLine1: 'x' }, { addressLine2: 'x'.repeat(251) }])('rejects invalid address %o', change => {
    expect(() => normalizeOrderInput({ ...input, shippingAddress: { ...address, ...change } })).toThrow(OrderInputError);
  });
});
