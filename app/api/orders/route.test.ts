import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), create: vi.fn(), findMany: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
const profileGate = vi.hoisted(() => ({ require: vi.fn(async (): Promise<Response | null> => null) }));
vi.mock("@/lib/onboarding-gate", () => ({ requireCompletedProfile: profileGate.require }));
vi.mock('@/lib/prisma', () => ({ prisma: { order: { findMany: mocks.findMany } } }));
vi.mock('@/lib/order-service', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/order-service')>(), createReservedOrder: mocks.create }));
import { POST, GET } from './route';
import { OrderServiceError } from '@/lib/order-service';
import type { NextRequest } from 'next/server';
const address = { recipientName: 'QA User', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'Test building 123' };
const payload = { items: [{ productId: 'p1', quantity: 1 }], idempotencyKey: 'request-key-123456', shippingAddress: address };
const request = (body: unknown = payload) => new Request('http://localhost/api/orders', { method: 'POST', body: JSON.stringify(body) }) as NextRequest;
beforeEach(() => { vi.stubEnv("COMMERCE_SCHEMA_READY", "true"); vi.clearAllMocks(); vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'true'); mocks.auth.mockResolvedValue({ user: { id: 'u1' } }); });
afterEach(() => vi.unstubAllEnvs());
describe('orders gate and input', () => {
  it.each([undefined, '', 'false', 'TRUE', '1', ' true '])('rejects disabled setting %s before consuming body or creating order', async value => {
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', value);
    const req = request();
    const res = await POST(req);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'COMMERCE_UNAVAILABLE' });
    expect(req.bodyUsed).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('does not create orders before migrations are confirmed', async () => {
    vi.stubEnv('COMMERCE_SCHEMA_READY', undefined);
    const req = request(); expect((await POST(req)).status).toBe(503);
    expect(req.bodyUsed).toBe(false); expect(mocks.create).not.toHaveBeenCalled();
  });
  it('authenticates before the gate', async () => {
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'false'); mocks.auth.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each([{ ...payload, shippingAddress: undefined }, { ...payload, idempotencyKey: undefined }, { ...payload, items: [{ productId: 'p1', quantity: 1, size: {} }] }])('rejects invalid contract before reservation', async body => {
    expect((await POST(request(body))).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('passes only authenticated ownership and normalized fields', async () => {
    mocks.create.mockResolvedValue({ id: 'o1' });
    const res = await POST(request({ ...payload, userId: 'attacker', total: 1 }));
    expect(res.status).toBe(200);
    expect(mocks.create).toHaveBeenCalledWith('u1', { ...payload, items: [{ productId: 'p1', quantity: 1, size: '', color: '' }] });
  });
  it('returns payload conflicts with a stable code', async () => {
    mocks.create.mockRejectedValue(new OrderServiceError('Conflict', 409, 'IDEMPOTENCY_CONFLICT'));
    const res = await POST(request());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });
  it('selects only legacy columns before migrations without closing order history', async () => {
    vi.stubEnv('COMMERCE_SCHEMA_READY', 'false'); mocks.findMany.mockResolvedValue([]);
    expect((await GET()).status).toBe(200);
    expect(mocks.findMany.mock.calls[0][0].select).toEqual({ id: true, userId: true, items: true, subtotal: true, shipping: true, total: true, status: true, idempotencyKey: true, createdAt: true, updatedAt: true });
  });
  it('allows owned history when orders are closed', async () => {
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'false'); mocks.findMany.mockResolvedValue([]);
    expect((await GET()).status).toBe(200);
    expect(mocks.findMany).toHaveBeenCalledWith({ where: { userId: 'u1' }, orderBy: { createdAt: 'desc' } });
  });
  it('logs only the error kind and Prisma code for unexpected failures', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.create.mockRejectedValue(Object.assign(new Error('Key (email)=(owner@potata.example)'), { name: 'PrismaClientKnownRequestError', code: 'P2034' }));
    const res = await POST(request());
    expect(res.status).toBe(500);
    expect(consoleError).toHaveBeenCalledWith('[orders POST] failed', { name: 'PrismaClientKnownRequestError', code: 'P2034' });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('owner@potata.example');
    consoleError.mockRestore();
  });
});

describe("POST /api/orders — 프로필 완료 확인", () => {
  it.each([403, 401])("완료 확인이 %i로 막으면 그대로 돌려주고 아무것도 처리하지 않는다", async (status) => {
    vi.clearAllMocks();
    vi.stubEnv('COMMERCE_SCHEMA_READY', 'true');
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'true');
    mocks.auth.mockResolvedValue({ user: { id: "member" } });
    const req = request();
    profileGate.require.mockResolvedValueOnce(Response.json({ success: false, code: "ONBOARDING_REQUIRED" }, { status }));
    const response = await POST(req);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code: "ONBOARDING_REQUIRED" });
    expect(profileGate.require).toHaveBeenCalledWith("member");
    expect(req.bodyUsed).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
