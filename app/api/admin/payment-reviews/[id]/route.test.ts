import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), detail: vi.fn(), record: vi.fn(), authorize: vi.fn(), user: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: mocks.user } } }));
vi.mock('@/lib/payment-review-auth', () => ({ authorizePaymentReviewWrite: mocks.authorize }));
vi.mock('@/lib/payment-review-service', async original => ({ ...await original<typeof import('@/lib/payment-review-service')>(), getPaymentReviewDetail: mocks.detail, recordPaymentReview: mocks.record }));
import { PaymentReviewServiceError } from '@/lib/payment-review-service';
import { AdminReauthRateLimitError } from '@/lib/benefits/admin-reauth';
import { MemberWriteError } from '@/lib/member-write';
import { GET, POST } from './route';
const context = { params: Promise.resolve({ id: 'attempt-1' }) };
const command = { disposition: 'REVIEWED', note: 'Provider account checked; manual action still required.', reference: 'case-123', expectedRevision: 2, idempotencyKey: 'review-retry-key-123' };
function request(body: unknown = command) { return new NextRequest('http://localhost/api/admin/payment-reviews/attempt-1', { method: 'POST', body: JSON.stringify(body) }); }
beforeEach(() => { vi.stubEnv("COMMERCE_SCHEMA_READY", "true"); vi.resetAllMocks(); vi.stubEnv('ADMIN_EMAILS', 'admin@example.test'); mocks.auth.mockResolvedValue({ user: { id: 'admin-1', email: 'admin@example.test' } }); mocks.authorize.mockResolvedValue(true); mocks.user.mockResolvedValue({ passwordHash: null }); });
afterEach(() => vi.unstubAllEnvs());
describe('payment review detail and record API', () => {
  it('rejects a withdrawn administrator during step-up before recording a review', async () => {
    mocks.authorize.mockRejectedValueOnce(new MemberWriteError('Sign in.', 401, 'MEMBER_GONE'));
    const response = await POST(request(), context);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ success: false, code: 'MEMBER_GONE', error: 'Sign in.' });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it.each([null, { user: { id: 'customer', email: 'customer@example.test' } }])('rejects unauthorized POST before parsing body %o', async session => {
    mocks.auth.mockResolvedValue(session); const req = request();
    expect((await POST(req, context)).status).toBe(session ? 403 : 401); expect(req.bodyUsed).toBe(false); expect(mocks.record).not.toHaveBeenCalled();
  });
  it('rejects invalid input before consuming reauth', async () => {
    expect((await POST(request({ ...command, note: 'short' }), context)).status).toBe(400);
    expect(mocks.authorize).not.toHaveBeenCalled(); expect(mocks.record).not.toHaveBeenCalled();
  });
  it('requires step-up and trusts URL/session rather than client actor or payment status', async () => {
    mocks.record.mockResolvedValue({ id: 'record-1' });
    const req = request({ ...command, attemptId: 'other', actorId: 'other-admin', paymentStatus: 'SUCCEEDED', reauthPassword: 'secret' });
    expect((await POST(req, context)).status).toBe(200);
    expect(mocks.authorize).toHaveBeenCalledWith('admin-1', req, 'secret');
    expect(mocks.record).toHaveBeenCalledWith('admin-1', { ...command, attemptId: 'attempt-1' });
  });
  it('rejects failed step-up before any audit write', async () => {
    mocks.authorize.mockResolvedValue(false);
    expect((await POST(request(), context)).status).toBe(403); expect(mocks.record).not.toHaveBeenCalled();
  });
  it('exposes stale conflict as 409 for an explicit refresh', async () => {
    mocks.record.mockRejectedValue(new PaymentReviewServiceError('Reload.', 409, 'REVIEW_STALE'));
    const response = await POST(request(), context); expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ code: 'REVIEW_STALE' });
  });
  it('returns a bounded rate-limit response', async () => {
    mocks.authorize.mockRejectedValue(new AdminReauthRateLimitError());
    const response = await POST(request(), context); expect(response.status).toBe(429); expect(response.headers.get('retry-after')).toBe('300');
  });
  it('scopes detail cursors and hides missing cases', async () => {
    mocks.detail.mockResolvedValue(null);
    expect((await GET(new NextRequest('http://localhost/api/admin/payment-reviews/attempt-1?eventCursor=e1&historyCursor=h1'), context)).status).toBe(404);
    expect(mocks.detail).toHaveBeenCalledWith('attempt-1', { eventCursor: 'e1', historyCursor: 'h1' });
  });
  it('protects GET from non-admin and returns no-store for authorized detail', async () => {
    mocks.auth.mockResolvedValue(null); expect((await GET(request(), context)).status).toBe(401); expect(mocks.detail).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValue({ user: { id: 'admin-1', email: 'admin@example.test' } }); mocks.detail.mockResolvedValue({ attempt: { id: 'attempt-1' }, events: { items: [] }, history: { items: [] } });
    const response = await GET(request(), context); expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
});
