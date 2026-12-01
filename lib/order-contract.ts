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
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OrderInputError('Invalid order request.');
  return value as Record<string, unknown>;
}
function text(value: unknown, min: number, max: number): string {
  if (typeof value !== 'string') throw new OrderInputError('Invalid order field.');
  const result = value.trim();
  if (result.length < min || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) throw new OrderInputError('Invalid order field.');
  return result;
}
export function normalizeShippingAddress(value: unknown): ShippingAddress {
  const address = record(value);
  const countryCode = address.countryCode;
  const emirate = text(address.emirate, 1, 50);
  const phone = text(address.phone, 8, 30).replace(/[\s()-]/g, '');
  if (countryCode !== 'AE' || !UAE_EMIRATES.includes(emirate as typeof UAE_EMIRATES[number]) || !/^\+971\d{8,9}$/.test(phone)) {
    throw new OrderInputError('A valid UAE address and +971 phone number are required.');
  }
  const addressLine2 = address.addressLine2 === undefined ? '' : text(address.addressLine2, 0, 250);
  return { recipientName: text(address.recipientName, 2, 100), phone, countryCode, emirate,
    addressLine1: text(address.addressLine1, 5, 250), ...(addressLine2 ? { addressLine2 } : {}) };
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
