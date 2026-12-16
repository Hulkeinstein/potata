import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), findFirst: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/prisma', () => ({ prisma: { order: { findFirst: mocks.findFirst } } }));
import { GET, POST } from './route';
const context = { params: Promise.resolve({ id: 'order-1' }) };
const request = (method = 'GET') => new Request('http://localhost/api/orders/order-1/payment?userId=other', { method, ...(method === 'POST' ? { body: JSON.stringify({ provider: 'attacker', status: 'SUCCEEDED', amountMinor: 1 }) } : {}) }) as NextRequest;
beforeEach(() => { vi.stubEnv("COMMERCE_SCHEMA_READY", "true"); vi.resetAllMocks(); mocks.auth.mockResolvedValue({ user: { id: 'owner' } }); });
afterEach(() => vi.unstubAllEnvs());
describe('payment API boundary', () => {
  it.each(['GET', 'POST'])('authenticates %s first', async method => {
    mocks.auth.mockResolvedValue(null);
    expect((await (method === 'GET' ? GET : POST)(request(method), context)).status).toBe(401);
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });
  it.each(['true', 'false'])('cannot create or confirm payment without an adapter, even commerce=%s', async value => {
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', value);
    const req = request('POST'); const response = await POST(req, context);
    expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ code: 'PAYMENT_UNAVAILABLE' });
    expect(req.bodyUsed).toBe(false); expect(mocks.findFirst).not.toHaveBeenCalled();
  });
  it('does not query the payment relation before migrations', async () => {
    vi.stubEnv('COMMERCE_SCHEMA_READY', 'false');
    expect((await GET(request(), context)).status).toBe(503); expect(mocks.findFirst).not.toHaveBeenCalled();
  });
  it('looks up only the session owner and selects a minimal private DTO', async () => {
    const payment = { id: 'attempt-1', status: 'PENDING', amountMinor: 13000, currency: 'AED', createdAt: '2026-12-01', updatedAt: '2026-12-01' };
    mocks.findFirst.mockResolvedValue({ id: 'order-1', status: 'PENDING', paymentAttempt: payment });
    const response = await GET(request(), context);
    expect(await response.json()).toEqual({ success: true, data: { orderId: 'order-1', orderStatus: 'PENDING', payment } });
    expect(mocks.findFirst).toHaveBeenCalledWith({ where: { id: 'order-1', userId: 'owner' }, select: { id: true, status: true, paymentAttempt: { select: { id: true, status: true, amountMinor: true, currency: true, createdAt: true, updatedAt: true } } } });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
  it('returns no payment before a provider attempt exists', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'order-1', status: 'PENDING', paymentAttempt: null });
    expect(await (await GET(request(), context)).json()).toMatchObject({ data: { payment: null } });
  });
  it('hides nonowned orders', async () => {
    mocks.findFirst.mockResolvedValue(null);
    expect((await GET(request(), context)).status).toBe(404);
  });
  it('does not expose internal failures', async () => {
    mocks.findFirst.mockRejectedValue(new Error('private-provider-secret'));
    const response = await GET(request(), context);
    expect(response.status).toBe(500); expect(JSON.stringify(await response.json())).not.toContain('private-provider-secret');
  });
  it('logs only the error kind and code for unexpected read failures', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.findFirst.mockRejectedValue(Object.assign(new Error('private-provider-secret'), { code: 'ECONNREFUSED' }));
    expect((await GET(request(), context)).status).toBe(500);
    expect(consoleError).toHaveBeenCalledWith('[order payment GET] failed', { name: 'Error', code: 'ECONNREFUSED' });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('private-provider-secret');
    consoleError.mockRestore();
  });
});
