export type VerifiedPaymentEvent = {
  provider: string;
  eventId: string;
  attemptId: string;
  externalPaymentId: string;
  kind: 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  amountMinor: number;
  currency: string;
};
export class PaymentInputError extends Error {}
export function paymentIdentifier(value: unknown, max = 255): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || value !== value.trim() || /[\u0000-\u001f\u007f]/.test(value)) throw new PaymentInputError('Invalid payment identifier.');
  return value;
}
export function paymentProvider(value: unknown): string {
  const provider = paymentIdentifier(value, 64);
  if (!/^[a-z][a-z0-9_-]*$/.test(provider)) throw new PaymentInputError('Invalid payment provider.');
  return provider;
}
export function normalizeVerifiedPaymentEvent(value: unknown): VerifiedPaymentEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PaymentInputError('Invalid payment event.');
  const event = value as Record<string, unknown>;
  if (!['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(event.kind as string)) throw new PaymentInputError('Unsupported payment event.');
  if (typeof event.amountMinor !== 'number' || !Number.isSafeInteger(event.amountMinor) || event.amountMinor < 0 || event.amountMinor > 2_147_483_647) throw new PaymentInputError('Invalid payment amount.');
  if (typeof event.currency !== 'string' || !/^[A-Z]{3}$/.test(event.currency)) throw new PaymentInputError('Invalid payment currency.');
  return { provider: paymentProvider(event.provider), eventId: paymentIdentifier(event.eventId), attemptId: paymentIdentifier(event.attemptId, 128), externalPaymentId: paymentIdentifier(event.externalPaymentId), kind: event.kind as VerifiedPaymentEvent['kind'], amountMinor: event.amountMinor, currency: event.currency };
}
export function aedToMinorUnits(total: number): number {
  const amount = total * 100;
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(amount) || amount > 2_147_483_647) throw new PaymentInputError('Invalid AED total.');
  return amount;
}
