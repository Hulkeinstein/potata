import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeCheckoutAttempt, getCheckoutAttemptKey } from './checkout-idempotency';
const request = { items: [{ productId: '1', quantity: 1 }], shippingAddress: { recipientName: 'Test Buyer', phone: '+971501234567', countryCode: 'AE' as const, emirate: 'Dubai', addressLine1: 'Test Building 12' } };
describe('checkout retry persistence', () => {
  beforeEach(() => { sessionStorage.clear(); vi.stubGlobal('crypto', webcrypto); });
  afterEach(() => vi.unstubAllGlobals());
  it('retains an ambiguous attempt across reloads and A→B→A changes without storing the address', async () => {
    const key = await getCheckoutAttemptKey(request, 'buyer-1');
    expect(await getCheckoutAttemptKey(request, 'buyer-1')).toBe(key);
    const changed = { ...request, items: [{ productId: '1', quantity: 2 }] };
    expect(await getCheckoutAttemptKey(changed, 'buyer-1')).not.toBe(key);
    expect(await getCheckoutAttemptKey(request, 'buyer-1')).toBe(key);
    const stored = sessionStorage.getItem('potata:checkout-attempts:v1')!;
    expect(stored).not.toContain('Buyer');
    expect(stored).not.toContain('971');
    expect(stored).not.toContain('Building');
    completeCheckoutAttempt(key);
    expect(await getCheckoutAttemptKey(request, 'buyer-1')).not.toBe(key);
  });
  it('canonicalizes line order, duplicates and phone formatting for safe retries', async () => {
    const key = await getCheckoutAttemptKey({ ...request, items: [{ productId: '1', quantity: 2 }] }, 'buyer-1');
    expect(await getCheckoutAttemptKey({ ...request, items: [{ productId: '1', quantity: 1 }, { productId: '1', quantity: 1 }], shippingAddress: { ...request.shippingAddress, phone: '+971 50 123 4567', recipientName: ' Test Buyer ' } }, 'buyer-1')).toBe(key);
  });
  it('같은 번호의 국내 표기와 국제 표기에 같은 재시도 키를 쓴다', async () => {
    const local = { ...request, shippingAddress: { ...request.shippingAddress, phone: '0501234567' } };
    expect(await getCheckoutAttemptKey(local, 'buyer-1')).toBe(await getCheckoutAttemptKey(request, 'buyer-1'));
  });
  it('keeps different accounts retry state separate', async () => {
    expect(await getCheckoutAttemptKey(request, 'buyer-1')).not.toBe(await getCheckoutAttemptKey(request, 'buyer-2'));
  });
  it('fails closed on corrupt retry state', async () => {
    sessionStorage.setItem('potata:checkout-attempts:v1', 'not-json');
    await expect(getCheckoutAttemptKey(request, 'buyer-1')).rejects.toThrow();
  });
});
