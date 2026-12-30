import { describe, expect, it } from 'vitest';
import { findQuantityProblem, MAX_OPEN_ORDER_QUANTITY, MAX_OPEN_ORDERS, MAX_OPTION_QUANTITY, normalizeOrderInput, OrderInputError, validateShippingAddress } from './order-contract';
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
  it.each([
    ['0501234567', '+971501234567'],
    ['(050) 123-45.67', '+971501234567'],
    ['\u061c٠٥٠\u200f١٢٣\u200e٤٥٦٧', '+971501234567'],
    ['00971501234567', '+971501234567'],
    ['971501234567', '+971501234567'],
    ['+9710501234567', '+971501234567'],
    ['021234567', '+97121234567'],
    ['\u2066+971\t(0)4 1234567\u2069', '+97141234567'],
  ])('배송지 번호 %s를 국제 표기로 통일한다', (phone, expected) => {
    const shippingAddress = { ...address, phone };
    const normalized = normalizeOrderInput({ ...input, shippingAddress }).shippingAddress;
    expect(normalized.phone).toBe(expected);
    expect(validateShippingAddress(shippingAddress)).toEqual({ ok: true, value: normalized });
  });
  it.each(['501234567', '8001234', '+97150123456', '+9715012345678', '+97181234567', '081234567', '+97100501234567'])('잘못된 번호 %s를 거절한다', phone => {
    const shippingAddress = { ...address, phone };
    expect(() => normalizeOrderInput({ ...input, shippingAddress })).toThrow(OrderInputError);
    expect(validateShippingAddress(shippingAddress)).toEqual({ ok: false, error: { phone: 'invalid' } });
  });
  it('공백뿐인 필수 칸을 모두 알려 준다', () => {
    expect(validateShippingAddress({ ...address, recipientName: ' ', phone: ' ', addressLine1: ' ', emirate: ' ' })).toEqual({
      ok: false, error: { recipientName: 'required', phone: 'required', addressLine1: 'required', emirate: 'required' },
    });
  });
  it('짧은 이름과 주소, 잘못된 전화번호와 미선택 지역을 구분한다', () => {
    expect(validateShippingAddress({ ...address, recipientName: ' x ', phone: '8001234', addressLine1: ' 1234 ', emirate: '' })).toEqual({
      ok: false, error: { recipientName: 'tooShort', phone: 'invalid', addressLine1: 'tooShort', emirate: 'required' },
    });
  });
  it('선택 주소도 길이와 자료형을 검사한다', () => {
    expect(validateShippingAddress({ ...address, addressLine2: 'x'.repeat(251) })).toEqual({
      ok: false, error: { addressLine2: 'tooLong' },
    });
    expect(() => normalizeOrderInput({ ...input, shippingAddress: { ...address, addressLine2: null } })).toThrow(OrderInputError);
  });
  it.each([{ countryCode: 'KR' }, { phone: '+9715012345' }, { emirate: 'Unknown' }, { recipientName: 'x' }, { addressLine1: 'x' }, { addressLine2: 'x'.repeat(251) }])('rejects invalid address %o', change => {
    expect(() => normalizeOrderInput({ ...input, shippingAddress: { ...address, ...change } })).toThrow(OrderInputError);
  });
});
