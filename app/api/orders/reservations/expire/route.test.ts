import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const run = vi.hoisted(() => vi.fn());
vi.mock('@/lib/order-service', () => ({ expireOrderReservations: run }));
import { POST } from './route';
import type { NextRequest } from 'next/server';
const secret = 'test-job-secret-12345678901234567890';
const request = (token?: string) => new Request('http://localhost/api/orders/reservations/expire', { method: 'POST', headers: token ? { authorization: token } : {} }) as NextRequest;
beforeEach(() => { vi.stubEnv("COMMERCE_SCHEMA_READY", "true"); vi.clearAllMocks(); vi.stubEnv('ORDER_RESERVATION_JOB_SECRET', secret); vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'false'); });
afterEach(() => vi.unstubAllEnvs());
describe('reservation expiry job', () => {
  it.each([undefined, '', 'short'])('fails closed with missing/weak config %s', async value => {
    vi.stubEnv('ORDER_RESERVATION_JOB_SECRET', value); expect((await POST(request())).status).toBe(503); expect(run).not.toHaveBeenCalled();
  });
  it.each([undefined, 'Bearer wrong', `Bearer ${secret}x`, secret])('rejects missing or invalid auth %s', async token => {
    expect((await POST(request(token))).status).toBe(401); expect(run).not.toHaveBeenCalled();
  });
  it('does not query new reservation columns before migrations', async () => {
    vi.stubEnv('COMMERCE_SCHEMA_READY', undefined);
    expect((await POST(request(`Bearer ${secret}`))).status).toBe(503); expect(run).not.toHaveBeenCalled();
  });
  it('allows cleanup while commerce is disabled', async () => {
    run.mockResolvedValue({ processed: 2, released: 2, batchLimit: 50 });
    expect((await POST(request(`Bearer ${secret}`))).status).toBe(200); expect(run).toHaveBeenCalledOnce();
  });
  it('logs processed and released counts on success', async () => {
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => {});
    run.mockResolvedValue({ processed: 3, released: 2, batchLimit: 50 });
    expect((await POST(request(`Bearer ${secret}`))).status).toBe(200);
    expect(consoleInfo).toHaveBeenCalledWith('[orders expiry] done', { processed: 3, released: 2, batchLimit: 50 });
    consoleInfo.mockRestore();
  });
  it('logs only the error kind and code when the job fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    run.mockRejectedValue(Object.assign(new Error('private detail'), { code: 'P1001' }));
    expect((await POST(request(`Bearer ${secret}`))).status).toBe(500);
    expect(consoleError).toHaveBeenCalledWith('[orders expiry] failed', { name: 'Error', code: 'P1001' });
    consoleError.mockRestore();
  });
});
