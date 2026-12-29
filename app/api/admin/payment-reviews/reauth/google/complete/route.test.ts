import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), admin: vi.fn(), verify: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/admin', () => ({ isAdmin: mocks.admin }));
vi.mock('@/lib/benefits/admin-step-up', () => ({ verifyGoogleStepUp: mocks.verify, consumeGoogleStepUp: vi.fn() }));
import { GET } from './route';
import { PAYMENT_REVIEW_SCOPE, PAYMENT_REVIEW_STEP_UP_COOKIE } from '@/lib/payment-review-auth';
const now = 1_700_000_000_000;
const req = (cookie?: string) => new Request('https://potata.test/api/admin/payment-reviews/reauth/google/complete?returnTo=https://evil.test', { headers: cookie ? { cookie } : {} });
beforeEach(() => { vi.clearAllMocks(); vi.setSystemTime(now); mocks.auth.mockResolvedValue({ user: { id: 'admin', email: 'admin@example.test' }, googleAuthTime: now / 1000 }); mocks.admin.mockReturnValue(true); mocks.verify.mockResolvedValue(true); });
afterEach(() => vi.useRealTimers());
describe('payment review Google verification completion', () => {
  it('verifies the payment scope and uses a fixed private callback destination', async () => {
    const response = await GET(req(`${PAYMENT_REVIEW_STEP_UP_COOKIE}=token`));
    expect(mocks.verify).toHaveBeenCalledWith('admin', 'token', PAYMENT_REVIEW_SCOPE);
    expect(response.status).toBe(307);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('location')).toBe('/admin/payments?stepUp=done');
    expect(response.headers.get('location')).not.toContain('evil.test');
    expect(response.headers.get('location')).not.toContain('potata.test');
    expect(response.headers.get('location')).not.toContain('token');
  });
  it.each([undefined, 'potata_admin_stepup=benefits-token', `${PAYMENT_REVIEW_STEP_UP_COOKIE}=%E0%A4%A`])('rejects absent/wrong/malformed cookies %s', async cookie => {
    const response = await GET(req(cookie));
    expect(response.headers.get('location')).toBe('/admin/payments?stepUp=failed'); expect(mocks.verify).not.toHaveBeenCalled();
  });
  it.each([undefined, (now - 10 * 60_000) / 1000, (now + 60_000) / 1000])('rejects missing or nonfresh Google authentication %s', async googleAuthTime => {
    mocks.auth.mockResolvedValue({ user: { id: 'admin', email: 'admin@example.test' }, googleAuthTime });
    expect((await GET(req(`${PAYMENT_REVIEW_STEP_UP_COOKIE}=token`))).headers.get('location')).toContain('stepUp=failed'); expect(mocks.verify).not.toHaveBeenCalled();
  });
  it('rejects a proof that belongs to a different scope or actor', async () => {
    mocks.verify.mockResolvedValue(false);
    expect((await GET(req(`${PAYMENT_REVIEW_STEP_UP_COOKIE}=wrong`))).headers.get('location')).toContain('stepUp=failed');
  });
  it('fails closed on an unexpected database error', async () => {
    mocks.verify.mockRejectedValue(new Error('private-secret'));
    const response = await GET(req(`${PAYMENT_REVIEW_STEP_UP_COOKIE}=token`));
    expect(response.status).toBe(307);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('location')).toBe('/admin/payments?stepUp=failed');
  });
});
