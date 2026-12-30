export const UAE_EMIRATES = ['Abu Dhabi', 'Dubai', 'Sharjah', 'Ajman', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah'] as const;
export type ShippingAddress = {
  recipientName: string;
  phone: string;
  countryCode: 'AE';
  emirate: string;
  addressLine1: string;
  addressLine2?: string;
};
export type OrderLine = { productId: string; quantity: number; size: string; color: string };
export type NormalizedOrderInput = { items: OrderLine[]; idempotencyKey: string; shippingAddress: ShippingAddress };
export class OrderInputError extends Error {}

// 결제 대기 주문 수와 수량은 판매 정책을 따른다.
export const MAX_OPTION_QUANTITY = 5;
export const MAX_OPEN_ORDERS = 2;
export const MAX_OPEN_ORDER_QUANTITY = 10;
export type QuantityProblem = 'option' | 'total';
type QuantityLine = { productId: string; quantity: number; size?: string | null; color?: string | null };
/** 같은 옵션을 합친 뒤 수량 정책을 넘는지 본다. 형식 확인(normalizeOrderInput)과 달리 재전송에는 적용하지 않는다. */
export function findQuantityProblem(lines: readonly QuantityLine[]): QuantityProblem | null {
  const options = new Map<string, number>();
  let total = 0;
  for (const line of lines) {
    const key = JSON.stringify([line.productId, line.size ?? '', line.color ?? '']);
    options.set(key, (options.get(key) ?? 0) + line.quantity);
    total += line.quantity;
  }
  if ([...options.values()].some(quantity => quantity > MAX_OPTION_QUANTITY)) return 'option';
  return total > MAX_OPEN_ORDER_QUANTITY ? 'total' : null;
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OrderInputError('Invalid order request.');
  return value as Record<string, unknown>;
}
function textProblem(value: string, min: number, max: number) {
  if (value.length < min) return value ? 'tooShort' : 'required';
  if (value.length > max) return 'tooLong';
  if (/[\u0000-\u001f\u007f]/.test(value)) return 'invalid';
}
function text(value: unknown, min: number, max: number): string {
  if (typeof value !== 'string') throw new OrderInputError('Invalid order field.');
  const result = value.trim();
  if (textProblem(result, min, max)) throw new OrderInputError('Invalid order field.');
  return result;
}
export type ShippingAddressErrors = Partial<Record<keyof ShippingAddress, 'required' | 'tooShort' | 'tooLong' | 'invalid'>>;
export function validateShippingAddress(address: Partial<Record<keyof ShippingAddress, unknown>>):
  { ok: true; value: ShippingAddress } | { ok: false; error: ShippingAddressErrors } {
  const error: ShippingAddressErrors = {};
  function field(key: keyof ShippingAddress, min: number, max: number) {
    const raw = address[key];
    const value = typeof raw === 'string' ? raw.trim() : '';
    const problem = raw !== undefined && typeof raw !== 'string' ? 'invalid' : textProblem(value, min, max);
    if (problem) error[key] = problem;
    return value;
  }
  const recipientName = field('recipientName', 2, 100);
  const rawPhone = typeof address.phone === 'string' ? address.phone.trim() : '';
  const phone = rawPhone
    .replace(/[\s().\p{Bidi_Control}-]/gu, '')
    // 두 아랍 숫자 범위 모두 유니코드의 마지막 16진수가 숫자 값이다.
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 0xf))
    .replace(/^(?:00971|971|\+971)0?/, '+971')
    .replace(/^0/, '+971');
  if (!rawPhone) error.phone = 'required';
  else if (rawPhone.length > 30) error.phone = 'tooLong';
  else if (!/^\+971(?:5\d{8}|[2-4679]\d{7})$/.test(phone)) error.phone = 'invalid';
  const addressLine1 = field('addressLine1', 5, 250);
  const addressLine2 = address.addressLine2 === undefined ? '' : field('addressLine2', 0, 250);
  const emirate = field('emirate', 1, 50);
  if (!UAE_EMIRATES.includes(emirate as typeof UAE_EMIRATES[number])) error.emirate ??= 'invalid';
  if (address.countryCode !== 'AE') error.countryCode = 'invalid';
  if (Object.keys(error).length) return { ok: false, error };
  return { ok: true, value: { recipientName, phone, countryCode: 'AE', emirate,
    addressLine1, ...(addressLine2 ? { addressLine2 } : {}) } };
}
export function normalizeShippingAddress(value: unknown): ShippingAddress {
  const result = validateShippingAddress(record(value));
  if (result.ok) return result.value;
  const { countryCode, emirate, phone } = result.error;
  if (countryCode || emirate === 'invalid' || phone === 'invalid') {
    throw new OrderInputError('A valid UAE address and +971 phone number are required.');
  }
  throw new OrderInputError('Invalid order field.');
}
export function normalizeOrderInput(value: unknown): NormalizedOrderInput {
  const body = record(value);
  const idempotencyKey = text(body.idempotencyKey, 16, 128);
  if (!/^[A-Za-z0-9_-]+$/.test(idempotencyKey)) throw new OrderInputError('Invalid idempotency key.');
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100) throw new OrderInputError('Order must have 1 to 100 lines.');
  const merged = new Map<string, OrderLine>();
  for (const raw of body.items) {
    const item = record(raw);
    const productId = text(item.productId, 1, 128);
    const size = item.size === undefined ? '' : text(item.size, 0, 100);
    const color = item.color === undefined ? '' : text(item.color, 0, 100);
    if (typeof item.quantity !== 'number' || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000) throw new OrderInputError('Invalid quantity.');
    const key = JSON.stringify([productId, size, color]);
    const quantity = (merged.get(key)?.quantity ?? 0) + item.quantity;
    if (quantity > 1000) throw new OrderInputError('Invalid quantity.');
    merged.set(key, { productId, size, color, quantity });
  }
  const items = [...merged.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, line]) => line);
  return { items, idempotencyKey, shippingAddress: normalizeShippingAddress(body.shippingAddress) };
}
