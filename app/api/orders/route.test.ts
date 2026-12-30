import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), create: vi.fn(), exists: vi.fn(), allowed: vi.fn(), findMany: vi.fn() }));
vi.mock('@/auth', () => ({ auth: mocks.auth }));
const profileGate = vi.hoisted(() => ({ require: vi.fn(async (): Promise<Response | null> => null) }));
vi.mock("@/lib/onboarding-gate", () => ({ requireCompletedProfile: profileGate.require }));
vi.mock('@/lib/prisma', () => ({ prisma: { order: { findMany: mocks.findMany } } }));
vi.mock('@/lib/order-service', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/order-service')>(), createReservedOrder: mocks.create, hasOrderForKey: mocks.exists, assertOrderAllowed: mocks.allowed }));
vi.mock('@/lib/rate-limit', async importOriginal => { const actual = await importOriginal<typeof import('@/lib/rate-limit')>(); return { ...actual, consumeSharedRateLimit: vi.fn(actual.consumeSharedRateLimit) }; });
import { POST, GET } from './route';
import { OrderServiceError } from '@/lib/order-service';
import { consumeSharedRateLimit, resetRateLimitsForTests } from '@/lib/rate-limit';
import type { NextRequest } from 'next/server';
const address = { recipientName: 'QA User', phone: '+971501234567', countryCode: 'AE', emirate: 'Dubai', addressLine1: 'Test building 123' };
const payload = { items: [{ productId: 'p1', quantity: 1 }], idempotencyKey: 'request-key-123456', shippingAddress: address };
const request = (body: unknown = payload) => new Request('http://localhost/api/orders', { method: 'POST', body: JSON.stringify(body) }) as NextRequest;
beforeEach(() => { vi.stubEnv("COMMERCE_SCHEMA_READY", "true"); vi.clearAllMocks(); vi.stubEnv('COMMERCE_ORDERS_ENABLED', 'true'); mocks.auth.mockResolvedValue({ user: { id: 'u1' } }); resetRateLimitsForTests(); mocks.exists.mockResolvedValue(false); mocks.allowed.mockResolvedValue(undefined); mocks.create.mockResolvedValue({ id: 'o1', status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: new Date(Date.now() + 60_000) }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
describe('orders gate and input', () => {
  it.each([
    ['false', 'false', 503],
    ['false', 'true', 503],
    ['true', 'false', 503],
    ['true', 'true', 200],
  ] as const)('스키마 준비 %s, 주문 활성화 %s일 때 주문 응답은 %i다', async (ready, enabled, status) => {
    vi.stubEnv('COMMERCE_SCHEMA_READY', ready);
    vi.stubEnv('COMMERCE_ORDERS_ENABLED', enabled);
    const res = await POST(request());
    expect(res.status).toBe(status);
    if (status === 503) expect(await res.json()).toMatchObject({ code: 'COMMERCE_UNAVAILABLE' });
    expect(mocks.create).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });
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
    const res = await POST(request({ ...payload, userId: 'attacker', total: 1 }));
    expect(res.status).toBe(200);
    expect(mocks.create).toHaveBeenCalledWith('u1', { ...payload, items: [{ productId: 'p1', quantity: 1, size: '', color: '' }] });
  });
  it('화면의 회원과 로그인한 회원이 다르면 401이다', async () => {
    expect((await POST(request({ ...payload, ownerId: 'u0' }))).status).toBe(401);
    expect(mocks.create).not.toHaveBeenCalled();
    expect((await POST(request({ ...payload, ownerId: 'u1' }))).status).toBe(200);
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

describe('주문 요청 한도', () => {
  const codes = async (response: Response) => [response.status, (await response.json()).code];
  const TEN_MINUTES = 10 * 60_000;
  /** 10분 한도와 하루 한도를 따로 보도록 UTC 자정 직후에서 시작해 시각을 옮긴다. */
  const startDay = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-01T00:00:01Z')); };
  const later = () => vi.setSystemTime(Date.now() + TEN_MINUTES);
  const freshOrder = () => mocks.create.mockImplementation(async () => ({ id: 'o1', status: 'PENDING', reservationStatus: 'ACTIVE', reservationExpiresAt: new Date(Date.now() + 60_000) }));

  it('새 주문은 하루 10건까지고 다음 날 다시 된다', async () => {
    startDay(); freshOrder();
    for (let i = 0; i < 10; i++) expect((await POST(request())).status).toBe(200);
    later();
    expect(await codes(await POST(request()))).toEqual([429, 'ORDER_DAILY_LIMIT']);
    expect(mocks.create).toHaveBeenCalledTimes(10);
    mocks.auth.mockResolvedValue({ user: { id: 'u2' } });
    expect((await POST(request())).status).toBe(200);
    mocks.auth.mockResolvedValue({ user: { id: 'u1' } });
    vi.setSystemTime(new Date('2027-01-02T00:00:01Z'));
    expect((await POST(request())).status).toBe(200);
  });
  it('정책에 걸린 새 주문은 10분 20번까지 세고 하루 횟수는 쓰지 않는다', async () => {
    startDay(); freshOrder();
    mocks.allowed.mockRejectedValue(new OrderServiceError('limit', 409, 'OPEN_ORDER_LIMIT', ['o1', 'o2']));
    const first = await POST(request());
    expect(first.status).toBe(409); expect(await first.json()).toMatchObject({ code: 'OPEN_ORDER_LIMIT', orderIds: ['o1', 'o2'] });
    for (let i = 0; i < 19; i++) expect((await POST(request())).status).toBe(409);
    expect(await codes(await POST(request()))).toEqual([429, 'ORDER_TOO_FREQUENT']);
    expect(mocks.allowed).toHaveBeenCalledTimes(20); expect(consumeSharedRateLimit).not.toHaveBeenCalled();
    later(); mocks.allowed.mockResolvedValue(undefined);
    for (let i = 0; i < 10; i++) expect((await POST(request())).status).toBe(200);
  });
  it('같은 주문의 재전송은 새 주문 한도와 무관하고 10분 60번까지다', async () => {
    startDay(); freshOrder();
    for (let i = 0; i < 10; i++) await POST(request());
    for (let i = 0; i < 11; i++) await POST(request());
    expect((await POST(request())).status).toBe(429);
    mocks.exists.mockResolvedValue(true); mocks.allowed.mockClear(); vi.mocked(consumeSharedRateLimit).mockClear();
    for (let i = 0; i < 60; i++) expect((await POST(request())).status).toBe(200);
    expect(await codes(await POST(request()))).toEqual([429, 'ORDER_TOO_FREQUENT']);
    expect(mocks.allowed).not.toHaveBeenCalled(); expect(consumeSharedRateLimit).not.toHaveBeenCalled();
    expect(mocks.exists).toHaveBeenCalledWith('u1', payload.idempotencyKey);
  });
  it('확인하는 사이 같은 주문이 저장됐으면 대기 한도에 걸려도 그 주문을 돌려준다', async () => {
    mocks.exists.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mocks.allowed.mockRejectedValue(new OrderServiceError('limit', 409, 'OPEN_ORDER_LIMIT', ['o1']));
    const response = await POST(request());
    expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ data: { id: 'o1' } });
    expect(consumeSharedRateLimit).not.toHaveBeenCalled();
  });
  it('확인하는 사이 같은 주문이 저장됐으면 하루 한도에 걸려도 그 주문을 돌려준다', async () => {
    startDay(); freshOrder();
    for (let i = 0; i < 10; i++) await POST(request());
    later();
    mocks.exists.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect((await POST(request())).status).toBe(200);
    expect(await codes(await POST(request()))).toEqual([429, 'ORDER_DAILY_LIMIT']);
  });
  it('하루 횟수를 셀 수 없으면 주문을 만들지 않는다', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(consumeSharedRateLimit).mockRejectedValueOnce(new Error('db down'));
    expect((await POST(request())).status).toBe(500);
    expect(mocks.create).not.toHaveBeenCalled(); log.mockRestore();
  });
  it.each([
    ['취소된', { status: 'CANCELLED', reservationStatus: 'RELEASED' }, 0, 409],
    ['예약이 만료된', { status: 'PENDING', reservationStatus: 'ACTIVE' }, -1_000, 409],
    ['결제된', { status: 'PAID', reservationStatus: 'COMMITTED' }, -1_000, 200],
  ])('%s 주문의 재전송', async (_name, state, offset, status) => {
    mocks.exists.mockResolvedValue(true);
    mocks.create.mockResolvedValue({ id: 'old', ...state, reservationExpiresAt: new Date(Date.now() + offset) });
    const response = await POST(request());
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject(status === 409 ? { success: false, code: 'ORDER_CLOSED', orderIds: ['old'] } : { success: true, data: { id: 'old' } });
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
