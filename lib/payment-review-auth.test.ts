import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ consume: vi.fn(), password: vi.fn() }));
vi.mock('@/lib/benefits/admin-step-up', () => ({ consumeGoogleStepUp: mocks.consume }));
vi.mock('@/lib/benefits/admin-reauth', () => ({ verifyAdminReauth: mocks.password }));
import { authorizePaymentReviewWrite, PAYMENT_REVIEW_SCOPE, PAYMENT_REVIEW_STEP_UP_COOKIE } from './payment-review-auth';
const req = (cookie?: string) => new Request('http://localhost/api/admin/payment-reviews', { headers: cookie ? { cookie } : {} });
beforeEach(() => { vi.resetAllMocks(); mocks.consume.mockResolvedValue(true); mocks.password.mockResolvedValue(true); });
describe('payment review write authorization', () => {
  it('consumes only an actor-bound payment-scoped cookie', async () => {
    expect(await authorizePaymentReviewWrite('actor', req(`${PAYMENT_REVIEW_STEP_UP_COOKIE}=token`))).toBe(true);
    expect(mocks.consume).toHaveBeenCalledWith('actor', 'token', PAYMENT_REVIEW_SCOPE);
  });
  it.each([undefined, 'potata_admin_stepup=benefits-token', `${PAYMENT_REVIEW_STEP_UP_COOKIE}=%E0%A4%A`, `${PAYMENT_REVIEW_STEP_UP_COOKIE}=a%20b`])('rejects missing/benefits/malformed proof %s', async cookie => {
    expect(await authorizePaymentReviewWrite('actor', req(cookie))).toBe(false);
    expect(mocks.consume).not.toHaveBeenCalled();
  });
  it('does not accept a proof in the request body', async () => {
    const request = new Request('http://localhost', { method: 'POST', body: JSON.stringify({ googleProof: 'token' }) });
    expect(await authorizePaymentReviewWrite('actor', request)).toBe(false);
  });
  it('verifies password server-side and propagates rate-limit errors', async () => {
    expect(await authorizePaymentReviewWrite('actor', req(), 'password')).toBe(true);
    expect(mocks.password).toHaveBeenCalledWith('actor', 'password');
    expect(mocks.consume).not.toHaveBeenCalled();
    mocks.password.mockRejectedValue(new Error('rate limit'));
    await expect(authorizePaymentReviewWrite('actor', req(), 'password')).rejects.toThrow('rate limit');
  });
});
