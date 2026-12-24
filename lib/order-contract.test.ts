import { describe, expect, it } from 'vitest';
import { findQuantityProblem, MAX_OPEN_ORDER_QUANTITY, MAX_OPEN_ORDERS, MAX_OPTION_QUANTITY, normalizeOrderInput, OrderInputError } from './order-contract';
const address = { recipientName: ' QA User ', phone: '+971 (50) 123-4567', countryCode: 'AE', emirate: 'Dubai', addressLine1: ' Test building ', addressLine2: ' ' };
const input = { items: [{ productId: 'p1', quantity: 1 }], idempotencyKey: 'request-key-123456', shippingAddress: address };
describe('수량 정책', () => {
  it('옵션 5개, 대기 2건, 합계 10개다', () => {
    expect([MAX_OPTION_QUANTITY, MAX_OPEN_ORDERS, MAX_OPEN_ORDER_QUANTITY]).toEqual([5, 2, 10]);
  });
  const line = (productId: string, quantity: number, size?: string) => ({ productId, quantity, size });
  it.each([
    ['옵션 5개', [line('a', 5)], null],
    ['합계 10개', [line('a', 5), line('b', 5)], null],
    ['옵션 6개', [line('a', 6)], 'option'],
    ['같은 옵션 3+3', [line('a', 3, 'M'), line('a', 3, 'M')], 'option'],
    ['크기 없음과 빈 값은 같은 옵션', [line('a', 3), line('a', 3, '')], 'option'],
    ['크기가 다르면 다른 옵션', [line('a', 3, 'M'), line('a', 3, 'L')], null],
    ['합계 11개', [line('a', 5), line('b', 5), line('c', 1)], 'total'],
  ])('%s', (_name, lines, expected) => { expect(findQuantityProblem(lines)).toBe(expected); });
  it('형식 확인은 수량 정책과 따로다', () => {
    expect(normalizeOrderInput({ ...input, items: [{ productId: 'p1', quantity: 6 }] }).items[0].quantity).toBe(6);
  });
});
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
