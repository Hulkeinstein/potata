// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as commerce from "./commerce-schema";
import { ACCOUNT_WITHDRAWAL_SOURCE, writeAsMember } from "./member-write";
import { prisma } from "./prisma";
import { settleOrdersForWithdrawal } from "./withdrawal-orders";
import { applyWithdrawal } from "./withdrawal-policy";
import { exportWithdrawalEvents, replayWithdrawals } from "./withdrawal-replay";

const enabled = process.env.RUN_ORDER_LIFECYCLE_INTEGRATION === "1"
  || (process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true");
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const loopback = ["127.0.0.1", "localhost"].includes(url.hostname) && ["postgres:", "postgresql:"].includes(url.protocol);
  const isolatedLocal = loopback && url.port === "55439" && ["/potata_launch_test_final", "/potata_review_test_final"].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"
    && url.port === "5432" && url.pathname === "/test";
  if (!isolatedLocal && !githubTestDatabase) throw new Error("허용된 격리 시험 DB에서만 탈퇴 복원을 검증합니다.");
}

const fullSchema = enabled && (await prisma.$queryRaw<{ ready: boolean }[]>`
  SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_schema = current_schema()
    AND table_name = 'Order' AND column_name = 'reservationStatus') AS ready
`)[0].ready;

const occurredAt = new Date("2026-02-03T04:05:06.789Z");
const userId = randomUUID();
const rejoinedId = randomUUID();
const blockedId = randomUUID();
const documentVersionId = randomUUID();
const productId = randomUUID();
const variantId = randomUUID();
const email = `replay-${userId}@example.test`;

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (!enabled) return;
  const ids = { in: [userId, rejoinedId, blockedId] };
  await prisma.$transaction(async tx => {
    if (fullSchema) await tx.paymentAttempt.deleteMany({ where: { order: { userId: blockedId } } });
    await tx.order.deleteMany({ where: { userId: ids } });
    if (fullSchema) await tx.product.deleteMany({ where: { id: productId } });
    await tx.user.deleteMany({ where: { id: ids } });
    await tx.legalDocumentVersion.deleteMany({ where: { id: documentVersionId } });
  });
});

async function createMember(id: string, address: string) {
  await prisma.user.create({ data: { id, email: address, name: "복원 시험", emailVerified: true } });
  await prisma.userConsent.create({ data: {
    userId: id, documentVersionId, source: "ONBOARDING", action: "GRANT", occurredAt: new Date("2026-01-01"),
  } });
}

async function snapshot(id: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id },
    include: { consents: { orderBy: { occurredAt: "asc" } }, ootdPosts: true },
  });
}

describe.skipIf(!enabled)("백업 복원 뒤 탈퇴 재적용", () => {
  beforeEach(async () => {
    vi.stubEnv("ADMIN_EMAILS", "admin@example.test");
    await prisma.legalDocumentVersion.create({ data: {
      id: documentVersionId, type: "TERMS", version: randomUUID(), locale: "en-AE", contentHash: randomUUID(),
    } });
    await createMember(userId, email);
  });

  it.each([false, true])("주문 설정이 실제 구조와 다르면 회원과 글을 바꾸지 않는다 (실행 %s)", async apply => {
    vi.spyOn(commerce, "commerceSchemaReady").mockReturnValue(!fullSchema);
    await prisma.oOTDPost.create({ data: { userId, caption: "보존할 글" } });
    const before = await snapshot(userId);
    const events = [{ userId, occurredAt: occurredAt.toISOString() }];
    await expect(replayWithdrawals(events, apply)).rejects.toThrow("COMMERCE_SCHEMA_READY");
    expect(await snapshot(userId)).toEqual(before);
  });

  it("원래 탈퇴 시각을 복구하고 두 번 실행해도 재가입자와 반환한 재고를 유지한다", async () => {
    vi.spyOn(commerce, "commerceSchemaReady").mockReturnValue(fullSchema);
    if (fullSchema) {
      await prisma.product.create({ data: {
        id: productId, name: "코트", brand: "QA", category: "outer", price: 120, imageUrl: "/coat",
        variants: { create: { id: variantId, stock: 3 } },
      } });
      await prisma.order.create({ data: {
        userId, items: [{ productId, quantity: 2 }], subtotal: 240, shipping: 10, total: 250,
        reservationStatus: "ACTIVE", reservationExpiresAt: new Date(Date.now() + 3600000),
        reservations: { create: { variantId, quantity: 2 } },
      } });
    }
    await writeAsMember({ self: userId, forWithdrawal: true }, async tx => {
      expect(await settleOrdersForWithdrawal(tx, userId, occurredAt)).toEqual({ ok: true });
      await applyWithdrawal(tx, { userId, email, occurredAt });
    });
    const events = (await exportWithdrawalEvents()).filter(event => event.userId === userId);
    expect(events).toEqual([{ userId, occurredAt: occurredAt.toISOString() }]);

    // 주문은 최신 원장에 맞춘 채 회원 자료만 복원한다. 예전 주소는 이미 새 회원이 쓴다.
    await createMember(rejoinedId, email);
    await prisma.userConsent.deleteMany({ where: { userId, source: ACCOUNT_WITHDRAWAL_SOURCE } });
    await prisma.user.update({ where: { id: userId }, data: {
      name: "복원 시험", email: `old-${userId}@example.test`, emailVerified: true, passwordHash: null,
    } });
    await prisma.oOTDPost.createMany({ data: [
      { userId, caption: "복원된 글" }, { userId: rejoinedId, caption: "재가입 후 쓴 글" },
    ] });
    const rejoined = await snapshot(rejoinedId);
    const restored = await snapshot(userId);
    const stock = () => prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } });
    if (fullSchema) expect((await stock()).stock).toBe(5);
    await replayWithdrawals(events, false);
    expect(await snapshot(userId)).toEqual(restored);
    expect(await replayWithdrawals(events, true)).toMatchObject({ applied: 1, pending: 0 });
    const first = await snapshot(userId);
    expect(first).toMatchObject({ name: "", emailVerified: false, ootdPosts: [] });
    expect(first.email).not.toBe(restored.email);
    expect(first.consents).toEqual([
      restored.consents[0],
      expect.objectContaining({ action: "WITHDRAW", source: ACCOUNT_WITHDRAWAL_SOURCE, documentVersionId, occurredAt }),
    ]);
    expect(await replayWithdrawals(events, true)).toMatchObject({ applied: 0, skipped: 1, pending: 0 });
    expect(await snapshot(userId)).toEqual(first);
    expect(await snapshot(rejoinedId)).toEqual(rejoined);
    if (fullSchema) expect((await stock()).stock).toBe(5);
  });

  it("미결 주문과 복원본에 없는 회원을 구분하고 다음 회원은 처리한다", async () => {
    vi.spyOn(commerce, "commerceSchemaReady").mockReturnValue(fullSchema);
    await createMember(blockedId, `blocked-${blockedId}@example.test`);
    const orderId = randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "Order" ("id", "userId", "items", "subtotal", "shipping", "total", "status", "idempotencyKey", "createdAt", "updatedAt")
      VALUES (${orderId}, ${blockedId}, '[]'::jsonb, 100, 10, 110, 'PENDING', ${randomUUID()}, NOW(), NOW())
    `;
    if (fullSchema) {
      await prisma.paymentAttempt.create({ data: {
        orderId, provider: "test", amountMinor: 11000, currency: "AED", status: "PENDING",
      } });
    }
    const blocked = await snapshot(blockedId);
    const events = [blockedId, randomUUID(), userId].map(id => ({ userId: id, occurredAt: occurredAt.toISOString() }));
    expect(await replayWithdrawals(events, true)).toMatchObject({ pending: 1, missing: 1, applied: 1 });
    expect(await snapshot(blockedId)).toEqual(blocked);
    expect((await snapshot(userId)).consents[1]).toMatchObject({ source: ACCOUNT_WITHDRAWAL_SOURCE, occurredAt });
  });
});
