/**
 * /api/orders 통합 테스트 — 실 Postgres 사용
 *
 * 전제: DATABASE_URL / DIRECT_URL 환경 변수가 실제 DB를 가리켜야 함.
 * (CI: postgres:16 컨테이너 / 로컬: 명시적으로 설정한 격리 개발 DB)
 * CI 또는 RUN_INTEGRATION 설정 시에만 실행한다. 운영 DB를 대상으로 실행하지 않는다.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";

// vi.hoisted: mock 참조를 vi.mock 호이스팅보다 먼저 초기화 (TDZ 회피)
const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock("@/auth", () => ({ auth: authMock }));

import { POST, GET } from "./route";
import { prisma } from "@/lib/prisma";
import { cancelReservedOrder } from "@/lib/order-service";
import { rateLimitStorageKey } from "@/lib/rate-limit";
import type { NextRequest } from "next/server";

const TEST_EMAIL = "order-itest@example.test";
// CI는 seed를 실행하지 않으므로 테스트용 Product를 직접 upsert
const TEST_PRODUCT = {
  id: "itest-prod",
  name: "Integration Test Product",
  brand: "Test Brand",
  price: 719,
  imageUrl: "https://example.com/test.png",
  category: "Outer",
};

// 요청 헬퍼
function makeReq(method: "POST" | "GET", body?: unknown): NextRequest {
  return new Request("http://localhost/api/orders", {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify({ shippingAddress: { recipientName: "QA User", phone: "+971501234567", countryCode: "AE", emirate: "Dubai", addressLine1: "Test building 123" }, ...(body as object) }) : undefined,
  }) as unknown as NextRequest;
}

// 통합 테스트는 실 DB(CI postgres)에서만 실행 — 로컬 npm run test는 건너뜀(라이브 Supabase 오염·42P05 방지).
const RUN_INTEGRATION = !!process.env.CI || !!process.env.RUN_INTEGRATION;

let userId: string;

beforeAll(async () => {
  if (!RUN_INTEGRATION) return;
  vi.stubEnv("COMMERCE_SCHEMA_READY", "true");
  vi.stubEnv("COMMERCE_ORDERS_ENABLED", "true");
  vi.stubEnv("ORDER_RESERVATION_TTL_MINUTES", "15");
  // 이메일 충돌 방지: 이전 테스트 잔존 데이터 먼저 삭제
  const existingUser = await prisma.user.findUnique({
    where: { email: TEST_EMAIL },
  });
  if (existingUser) {
    await prisma.order.deleteMany({ where: { userId: existingUser.id } });
    await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
  }

  // CI는 seed를 실행하지 않으므로 테스트용 Product를 직접 upsert
  await prisma.product.upsert({
    where: { id: TEST_PRODUCT.id },
    create: TEST_PRODUCT,
    update: {},
  });

  // 주문은 구매 가능한 variant(옵션별 재고)를 요구한다 — 없으면 품절로 409.
  // 이 테스트는 옵션을 지정하지 않으므로 기본 옵션(size "", color "")의 재고가 필요하다.
  await prisma.productVariant.upsert({
    where: { productId_size_color: { productId: TEST_PRODUCT.id, size: "", color: "" } },
    create: { productId: TEST_PRODUCT.id, size: "", color: "", stock: 10 },
    update: { stock: 10, isManuallySoldOut: false },
  });

  // 테스트 유저 생성
  const user = await prisma.user.create({
    data: {
      email: TEST_EMAIL,
      name: "OrderITest",
      passwordHash: "x",
      emailVerified: true,
      onboardingCompletedAt: new Date(),
    },
  });
  userId = user.id;

  // auth mock: 생성된 실 userId 반환
  authMock.mockResolvedValue({ user: { id: userId } });
});

afterAll(async () => {
  if (!RUN_INTEGRATION) return;
  if (userId) {
    await prisma.order.deleteMany({ where: { userId } });
    await prisma.rateLimitBucket.deleteMany({ where: { key: await rateLimitStorageKey(`activity:orderDaily:${userId}`) } });
  }
  await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
  await prisma.product.deleteMany({ where: { id: TEST_PRODUCT.id } });
  await prisma.$disconnect();
  vi.unstubAllEnvs();
});

describe.skipIf(!RUN_INTEGRATION)("POST /api/orders (통합 — 실 DB)", () => {
  it("테스트 1 (생성): 주문이 DB에 올바른 값으로 생성된다", async () => {
    const quantity = 2;
    const expectedSubtotal = TEST_PRODUCT.price * quantity; // 719 * 2 = 1438
    const expectedShipping = 0; // AED 500 이상은 무료배송
    const expectedTotal = expectedSubtotal + expectedShipping; // 1438

    const res = await POST(
      makeReq("POST", {
        items: [{ productId: TEST_PRODUCT.id, quantity }],
        idempotencyKey: "itest-request-key-1",
      })
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as { success: boolean; data: unknown };
    expect(json.success).toBe(true);

    // DB에서 직접 확인
    const order = await prisma.order.findFirst({ where: { userId } });
    expect(order).not.toBeNull();
    expect(order!.status).toBe("PENDING");
    expect(order!.reservationStatus).toBe("ACTIVE");
    expect(order!.shippingAddress).toMatchObject({ emirate: "Dubai" });
    expect(order!.requestHash).toHaveLength(64);
    expect(order!.total).toBe(expectedTotal);
    expect(order!.subtotal).toBe(expectedSubtotal);
    expect(order!.shipping).toBe(expectedShipping);

    // items JSON 스냅샷 역직렬화 검증
    const items = order!.items as Array<{
      productId: string;
      price: number;
      quantity: number;
    }>;
    expect(Array.isArray(items)).toBe(true);
    expect(items[0].productId).toBe(TEST_PRODUCT.id);
    expect(items[0].price).toBe(TEST_PRODUCT.price);
    expect(items[0].quantity).toBe(quantity);
  });

  it("테스트 2 (멱등성): 동일 idempotencyKey 재호출 시 주문이 중복 생성되지 않는다", async () => {
    // 동일 idempotencyKey "itest-request-key-1"로 재호출
    const res = await POST(
      makeReq("POST", {
        items: [{ productId: TEST_PRODUCT.id, quantity: 2 }],
        idempotencyKey: "itest-request-key-1",
      })
    );

    expect(res.status).toBe(200);
    // 주문이 1개만 존재해야 함 (중복 생성 안 됨)
    const count = await prisma.order.count({ where: { userId } });
    expect(count).toBe(1);
  });
});

describe.skipIf(!RUN_INTEGRATION)("GET /api/orders (통합 — 실 DB)", () => {
  it("테스트 3 (GET): 인증 유저의 주문 목록이 반환된다", async () => {
    const res = await GET();

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      success: boolean;
      data: Array<{ userId: string; id: string }>;
    };
    expect(json.success).toBe(true);
    expect(Array.isArray(json.data)).toBe(true);

    // 본인 주문이 포함되어야 함
    const hasOurOrder = json.data.some((o) => o.userId === userId);
    expect(hasOurOrder).toBe(true);

    // 모든 반환된 주문이 본인 것이어야 함 (IDOR 방지)
    const allBelongToUser = json.data.every((o) => o.userId === userId);
    expect(allBelongToUser).toBe(true);
  });
});

describe.skipIf(!RUN_INTEGRATION)("POST /api/orders 배송비 경계 (실 DB)", () => {
  // 결제 대기 주문은 회원당 2건까지라 앞 주문을 취소하고 시작한다.
  beforeEach(async () => {
    const open = await prisma.order.findMany({ where: { userId, status: "PENDING", reservationStatus: "ACTIVE" }, select: { id: true } });
    for (const order of open) await cancelReservedOrder(userId, order.id);
  });
  it.each([
    { subtotal: 499, shipping: 30, total: 529 },
    { subtotal: 500, shipping: 0, total: 500 },
    { subtotal: 501, shipping: 0, total: 501 },
  ])("서버 DB 가격 AED $subtotal로 배송비·총계를 저장한다", async ({ subtotal, shipping, total }) => {
    await prisma.product.update({ where: { id: TEST_PRODUCT.id }, data: { price: subtotal } });
    const idempotencyKey = `itest-shipping-${subtotal}`;
    try {
      const res = await POST(makeReq("POST", {
        items: [{ productId: TEST_PRODUCT.id, quantity: 1, price: 1 }],
        subtotal: 1,
        shipping: 999,
        total: 1,
        idempotencyKey,
      }));
      expect(res.status).toBe(200);
      const order = await prisma.order.findFirst({ where: { userId, idempotencyKey } });
      expect(order).toMatchObject({ subtotal, shipping, total });
      const items = order!.items as Array<{ price: number }>;
      expect(items[0].price).toBe(subtotal);
    } finally {
      await prisma.product.update({ where: { id: TEST_PRODUCT.id }, data: { price: TEST_PRODUCT.price } });
    }
  });
});

describe.skipIf(!RUN_INTEGRATION)("POST /api/orders 프로필 완료 확인 (실 DB)", () => {
  it("프로필을 마치지 않은 회원은 주문도 재고 예약도 만들지 않는다", async () => {
    const variantKey = { productId_size_color: { productId: TEST_PRODUCT.id, size: "", color: "" } };
    const before = await prisma.productVariant.findUniqueOrThrow({ where: variantKey });
    const idempotencyKey = "itest-incomplete-profile";
    await prisma.user.update({ where: { id: userId }, data: { onboardingCompletedAt: null } });
    try {
      const res = await POST(makeReq("POST", { items: [{ productId: TEST_PRODUCT.id, quantity: 1 }], idempotencyKey }));
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ success: false, code: "ONBOARDING_REQUIRED" });
      expect(await prisma.order.count({ where: { userId, idempotencyKey } })).toBe(0);
      expect((await prisma.productVariant.findUniqueOrThrow({ where: variantKey })).stock).toBe(before.stock);
    } finally {
      await prisma.user.update({ where: { id: userId }, data: { onboardingCompletedAt: new Date() } });
    }
  });
});
