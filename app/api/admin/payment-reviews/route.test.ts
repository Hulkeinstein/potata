import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), list: vi.fn(), user: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: mocks.user } } }));
vi.mock('@/lib/payment-review-service', () => ({ listPaymentReviews: mocks.list }));
import { GET } from './route';
beforeEach(() => { vi.stubEnv("COMMERCE_SCHEMA_READY", "true"); vi.resetAllMocks(); vi.stubEnv('ADMIN_EMAILS', 'admin@example.test'); mocks.auth.mockResolvedValue({ user: { id: 'admin-1', email: 'admin@example.test' } }); mocks.list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 }); mocks.user.mockResolvedValue({ passwordHash: 'private-hash' }); });
afterEach(() => vi.unstubAllEnvs());
describe('admin payment queue API', () => {
  it.each([null, { user: { id: 'customer', email: 'customer@example.test' } }])('denies non-admin before reading data %o', async session => {
    mocks.auth.mockResolvedValue(session);
    expect((await GET(new NextRequest('http://localhost/api/admin/payment-reviews'))).status).toBe(session ? 403 : 401);
    expect(mocks.list).not.toHaveBeenCalled(); expect(mocks.user).not.toHaveBeenCalled();
  });
  it('does not query new ledger tables until migrations are confirmed', async () => {
    vi.stubEnv('COMMERCE_SCHEMA_READY', 'false');
    const response = await GET(new NextRequest('http://localhost/api/admin/payment-reviews'));
    expect(response.status).toBe(503); expect(mocks.list).not.toHaveBeenCalled(); expect(mocks.user).not.toHaveBeenCalled();
  });
  it('paginates an empty queue and exposes only the reauth method', async () => {
    const response = await GET(new NextRequest('http://localhost/api/admin/payment-reviews?status=ALL&q=txn-1&page=2'));
    expect(mocks.list).toHaveBeenCalledWith({ status: 'ALL', query: 'txn-1', page: 2, pageSize: 25 });
    const body = await response.json(); expect(body.data.reauthMethod).toBe('PASSWORD'); expect(JSON.stringify(body)).not.toContain('private-hash');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
  it('does not expose a database exception', async () => {
    mocks.list.mockRejectedValue(new Error('private-db-host'));
    const response = await GET(new NextRequest('http://localhost/api/admin/payment-reviews'));
    expect(response.status).toBe(500); expect(JSON.stringify(await response.json())).not.toContain('private-db-host');
  });
});
