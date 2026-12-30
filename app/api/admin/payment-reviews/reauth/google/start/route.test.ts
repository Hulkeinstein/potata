import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), admin: vi.fn(), start: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/admin', () => ({ isAdmin: mocks.admin }));
vi.mock('@/lib/benefits/admin-step-up', () => ({ startGoogleStepUp: mocks.start, consumeGoogleStepUp: vi.fn() }));
import { POST } from './route';
import { MemberWriteError } from '@/lib/member-write';
import { PAYMENT_REVIEW_SCOPE, PAYMENT_REVIEW_STEP_UP_COOKIE } from '@/lib/payment-review-auth';
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { id: 'admin', email: 'admin@example.test' } }); mocks.admin.mockReturnValue(true); mocks.start.mockResolvedValue('private-token'); });
afterEach(() => vi.unstubAllEnvs());
describe('payment review Google verification start', () => {
  it('returns the member conflict without issuing a cookie', async () => {
    mocks.start.mockRejectedValueOnce(new MemberWriteError('Retry.', 409, 'WRITE_RETRY'));
    const response = await POST();
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ success: false, code: 'WRITE_RETRY', error: 'Retry.' });
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('issues only a scoped secure httpOnly cookie in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const response = await POST(); const cookie = response.headers.get('set-cookie')!;
    expect(mocks.start).toHaveBeenCalledWith('admin', PAYMENT_REVIEW_SCOPE);
    expect(cookie).toContain(`${PAYMENT_REVIEW_STEP_UP_COOKIE}=private-token`);
    expect(cookie).toContain('Path=/api/admin/payment-reviews'); expect(cookie).toContain('Max-Age=300');
    expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('Secure'); expect(cookie).toContain('SameSite=lax');
    expect(JSON.stringify(await response.json())).not.toContain('private-token');
  });
  it('rejects anonymous users before writing a proof', async () => {
    mocks.auth.mockResolvedValue(null); expect((await POST()).status).toBe(401); expect(mocks.start).not.toHaveBeenCalled();
  });
  it('rejects non-admins before writing a proof', async () => {
    mocks.admin.mockReturnValue(false); expect((await POST()).status).toBe(403); expect(mocks.start).not.toHaveBeenCalled();
  });
  it('keeps errors private', async () => {
    mocks.start.mockRejectedValue(new Error('database-secret'));
    const response = await POST(); expect(response.status).toBe(500); expect(JSON.stringify(await response.json())).not.toContain('database-secret');
  });
});
