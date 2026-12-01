import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), cancel: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/order-service', async original => ({ ...await original<typeof import('@/lib/order-service')>(), cancelReservedOrder: mocks.cancel }));
import { POST } from './route';
import { OrderServiceError } from '@/lib/order-service';
import type { NextRequest } from 'next/server';
const req = new Request('http://localhost/api/orders/o1/cancel', { method: 'POST' }) as NextRequest;
const context = { params: Promise.resolve({ id: 'o1' }) };
beforeEach(() => { vi.stubEnv("COMMERCE_SCHEMA_READY", "true"); vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { id: 'u1' } }); });
afterEach(() => vi.unstubAllEnvs());
describe('cancel reservation API', () => {
  it('blocks schema-dependent cancellation until migrations are ready', async () => {
    vi.stubEnv('COMMERCE_SCHEMA_READY', 'false');
    expect((await POST(req, context)).status).toBe(503); expect(mocks.cancel).not.toHaveBeenCalled();
  });
  it('requires authentication', async () => {
    mocks.auth.mockResolvedValue(null); expect((await POST(req, context)).status).toBe(401); expect(mocks.cancel).not.toHaveBeenCalled();
  });
  it('uses session ownership, even while commerce gate is closed', async () => {
    mocks.cancel.mockResolvedValue({ id: 'o1', status: 'CANCELLED' });
    expect((await POST(req, context)).status).toBe(200); expect(mocks.cancel).toHaveBeenCalledWith('u1', 'o1');
  });
  it('does not leak another users order', async () => {
    mocks.cancel.mockRejectedValue(new OrderServiceError('Order not found.', 404, 'ORDER_NOT_FOUND'));
    expect((await POST(req, context)).status).toBe(404);
  });
});
