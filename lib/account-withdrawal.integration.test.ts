// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { OrderStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { revalidatePath, revalidateTag } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withdrawAccount } from "./account-withdrawal";
import { authorizeCredentials, refreshSessionToken, signInSessionToken } from "./auth-providers";
import * as commerce from "./commerce-schema";
import { ACCOUNT_WITHDRAWAL_SOURCE } from "./member-write";
import { legalDocumentUpsert } from "./onboarding";
import { hasPassword } from "./password";
import { prisma } from "./prisma";
import { getPublicProfile } from "./profile";
import { resetRateLimitsForTests } from "./rate-limit";
import { sessionStamp } from "./session-stamp";
import type { WithdrawalRequest } from "./withdrawal-confirmation";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));

// 마지막 쓰기만 실패시켜 실제 transaction의 되돌림을 관찰한다.
const failure = vi.hoisted(() => ({ userId: "", error: new Error("탈퇴 기록 삽입 실패") }));
vi.mock("./prisma", async (original) => {
  const { prisma } = await original<typeof import("./prisma")>();
  return { prisma: prisma.$extends({
    query: { userConsent: {
      async create({ args, query }) {
        if (args.data.userId === failure.userId && args.data.source === "ACCOUNT_WITHDRAWAL") throw failure.error;
        return query(args);
      },
    } },
  }) };
});

const enabled = process.env.RUN_ORDER_LIFECYCLE_INTEGRATION === "1"
  || (process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true");
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const loopback = ["127.0.0.1", "localhost"].includes(url.hostname) && ["postgres:", "postgresql:"].includes(url.protocol);
  const isolatedLocal = loopback && url.port === "55439" && ["/potata_launch_test_final", "/potata_review_test_final"].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"
    && url.port === "5432" && url.pathname === "/test";
  if (!isolatedLocal && !githubTestDatabase) throw new Error("Account security integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.");
}

const fullSchema = enabled && (await prisma.$queryRaw<{ ready: boolean }[]>`
  SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_schema = current_schema()
    AND table_name = 'Order' AND column_name = 'reservationStatus') AS ready
`)[0].ready;

const password = "withdrawal-test-password";
const orderBy = { id: "asc" } as const;
const owned = {
  users: new Set<string>(), products: new Set<string>(), codes: new Set<string>(), documents: new Set<string>(),
};
function own(ids: Set<string>) {
  const id = randomUUID();
  ids.add(id);
  return id;
}

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "withdrawal-integration-test-only");
  // 시험이 실제 사진 저장소에 닿지 않게 비운다. 그래서 사진 정리는 언제나 남음으로 끝난다.
  for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_PROFILE_BUCKET"]) vi.stubEnv(name, "");
  resetRateLimitsForTests();
  vi.spyOn(commerce, "commerceSchemaReady").mockReturnValue(fullSchema);
});

afterEach(async () => {
  failure.userId = "";
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  if (!enabled) return;
  const userId = { in: [...owned.users] };
  await prisma.$transaction(async tx => {
    if (fullSchema) {
      const attempt = { order: { userId } };
      await tx.paymentReviewRecord.deleteMany({ where: { attempt } });
      await tx.paymentEvent.deleteMany({ where: { attempt } });
      await tx.paymentAttempt.deleteMany({ where: attempt });
    }
    await tx.order.deleteMany({ where: { userId } });
    await tx.userCouponGrant.deleteMany({ where: { userId } });
    await tx.couponIssuanceBatch.deleteMany({ where: { actorId: userId } });
    await tx.couponCampaign.deleteMany({ where: { creatorId: userId } });
    await tx.benefitAdminAudit.deleteMany({ where: { actorId: userId } });
    await tx.pointLedgerEntry.deleteMany({ where: { userId } });
    await tx.verificationCode.deleteMany({ where: { id: { in: [...owned.codes] } } });
    await tx.product.deleteMany({ where: { id: { in: [...owned.products] } } });
    await tx.user.deleteMany({ where: { id: userId } });
    await tx.legalDocumentVersion.deleteMany({ where: { id: { in: [...owned.documents] }, consents: { none: {} } } });
  });
  for (const ids of Object.values(owned)) ids.clear();
});

async function member(byPassword = false) {
  const id = own(owned.users);
  const email = `case_${id}@example.test`;
  const handle = `qa${id.slice(0, 8)}`;
  const user = await prisma.user.create({ data: {
    id, email, name: "탈퇴 시험", handle, avatar: `https://example.test/${id}`,
    passwordHash: byPassword ? await bcrypt.hash(password, 4) : null,
    emailVerified: true, onboardingCompletedAt: new Date(),
  } });
  const request: WithdrawalRequest = {
    sessionStamp: sessionStamp(id, user.passwordHash),
    userId: id, shownEmail: email, signInId: randomUUID(), googleAuthTime: Math.floor(Date.now() / 1000),
    confirmation: byPassword ? { method: "password", currentPassword: password } : { method: "google" },
  };
  return { user, handle, request };
}

async function currentTerms() {
  // 이미 다른 시험이 쓰는 문서라면 정리 대상에 넣지 않는다.
  const { create, where } = legalDocumentUpsert("TERMS");
  const id = randomUUID();
  const { count } = await prisma.legalDocumentVersion.createMany({ data: [{ id, ...create }], skipDuplicates: true });
  if (count) owned.documents.add(id);
  return (await prisma.legalDocumentVersion.findUniqueOrThrow({ where })).id;
}

async function seed(byPassword: boolean) {
  const main = await member(byPassword);
  const { id: userId, email } = main.user;
  const { user: { id: actorId } } = await member();
  const productId = own(owned.products);
  const variantId = randomUUID();
  await prisma.product.create({ data: {
    id: productId, name: "코트", brand: "QA", category: "outer", price: 120, imageUrl: "/coat",
    rating: 3, reviewCount: 2, variants: { create: { id: variantId, stock: 3 } },
  } });
  await prisma.userSettings.create({ data: { userId, preferredSize: "S", heightCm: 170, weightKg: 60 } });
  await prisma.wishlistItem.create({ data: { userId, productId } });
  await prisma.cartItem.create({ data: { userId, productId } });
  await prisma.recentTryOn.create({ data: { userId, productId } });
  await prisma.adminStepUpProof.create({ data: { actorId: userId, tokenHash: randomUUID(), scope: "test", expiresAt: new Date() } });
  for (const [owner, visitor] of [[userId, actorId], [actorId, userId]]) {
    const follow = await prisma.follow.create({ data: { followerId: visitor, followingId: owner } });
    await prisma.notification.create({ data: { recipientId: owner, actorId: visitor, type: "FOLLOW", sourceFollowId: follow.id } });
    const post = await prisma.oOTDPost.create({ data: {
      userId: owner, caption: "글", imageUrls: ["/photo"], products: { create: { productId } },
    } });
    await prisma.oOTDComment.create({ data: { userId: visitor, postId: post.id, content: "댓글" } });
    await prisma.oOTDLike.create({ data: { userId: visitor, postId: post.id } });
    await prisma.question.create({ data: {
      userId: owner, productId, content: "문의", answers: { create: { userId: actorId, content: "답변" } },
    } });
    await prisma.review.create({ data: { userId: owner, productId, rating: owner === userId ? 1 : 5, imageUrls: ["/review"] } });
  }

  let termsId: string;
  if (byPassword) {
    for (const [type, date] of [["TERMS", 1], ["TERMS", 2], ["MARKETING", 3]] as const) {
      const documentVersionId = own(owned.documents);
      await prisma.legalDocumentVersion.create({ data: {
        id: documentVersionId, type, version: randomUUID(), locale: "en-AE", contentHash: randomUUID(),
      } });
      await prisma.userConsent.create({ data: {
        userId, documentVersionId, source: "ONBOARDING", action: "GRANT", occurredAt: new Date(2025, 0, date),
      } });
    }
    termsId = (await prisma.userConsent.findFirstOrThrow({
      where: { userId, documentVersion: { type: "TERMS" } }, orderBy: { occurredAt: "desc" },
    })).documentVersionId;
  } else {
    termsId = await currentTerms();
  }

  const campaign = await prisma.couponCampaign.create({ data: {
    name: "쿠폰", ratePercent: 10, minOrderAed: 50, maxDiscountAed: 20, scope: "ALL_PRODUCTS", creatorId: actorId, reason: "지급",
  } });
  const similar = email.replace("_", "x");
  for (const targetEmail of [email, email.toUpperCase(), similar]) {
    await prisma.verificationCode.create({ data: {
      id: own(owned.codes), email: targetEmail, name: "대기", passwordHash: "pending", code: "123456", expiresAt: new Date(Date.now() + 60000),
    } });
    const batch = await prisma.couponIssuanceBatch.create({ data: {
      campaignId: campaign.id, audience: "INDIVIDUAL", recipientCountSnapshot: 1, audienceDigest: randomUUID(),
      requestHash: randomUUID(), targetEmail, actorId, reason: "발급", idempotencyKey: randomUUID(), status: "COMPLETED",
    } });
    if (targetEmail === email) {
      await prisma.userCouponGrant.create({ data: { userId, batchId: batch.id, campaignId: campaign.id } });
    }
  }
  await prisma.benefitAdminAudit.create({ data: {
    action: "ISSUE", targetId: campaign.id, actorId, reason: "감사", requestHash: randomUUID(), idempotencyKey: randomUUID(),
  } });
  await prisma.pointLedgerEntry.create({ data: {
    userId, type: "ADMIN_GRANT", amount: 20, reason: "지급", actorId, sourceKey: randomUUID(),
  } });

  const order = {
    userId, items: [{ productId, quantity: 1 }], subtotal: 120, shipping: 10, total: 130,
    shippingAddress: { name: "수령인", phone: "000", address: "시험 배송지" },
  };
  const paid = await prisma.order.create({ data: { ...order, status: "PAID", reservationStatus: "COMMITTED" } });
  await prisma.order.create({ data: { ...order, status: "CANCELLED", reservationStatus: "RELEASED" } });
  const payment = { provider: "test", amountMinor: 13000, currency: "AED", externalPaymentId: randomUUID() };
  const attempt = await prisma.paymentAttempt.create({ data: { ...payment, orderId: paid.id, status: "SUCCEEDED" } });
  await prisma.paymentEvent.create({ data: {
    ...payment, attemptId: attempt.id, eventId: randomUUID(), requestHash: randomUUID(), kind: "SUCCEEDED", result: "APPLIED",
  } });
  await prisma.paymentReviewRecord.create({ data: {
    attemptId: attempt.id, actorId, actorName: "관리자", disposition: "REVIEWED", previousStatus: "OPEN",
    note: "정상", expectedRevision: 0, idempotencyKey: randomUUID(), requestHash: randomUUID(),
    paymentStatus: "SUCCEEDED", orderStatus: "PAID", reservationStatus: "COMMITTED",
  } });
  return { ...main, userId, actorId, productId, variantId, order, termsId, similar, attempt };
}
type Fixture = Awaited<ReturnType<typeof seed>>;

async function snapshot({ userId, actorId, productId, similar, user }: Fixture) {
  const members = { in: [userId, actorId] };
  return {
    members: await prisma.user.findMany({ where: { id: members }, orderBy }),
    product: await prisma.product.findUniqueOrThrow({ where: { id: productId }, include: { variants: true } }),
    settings: await prisma.userSettings.findMany({ where: { userId } }),
    proof: await prisma.adminStepUpProof.findMany({ where: { actorId: userId } }),
    wishlist: await prisma.wishlistItem.findMany({ where: { userId } }),
    cart: await prisma.cartItem.findMany({ where: { userId } }),
    recent: await prisma.recentTryOn.findMany({ where: { userId } }),
    follow: await prisma.follow.findMany({ where: { OR: [{ followerId: userId }, { followingId: userId }] }, orderBy }),
    notices: await prisma.notification.findMany({ where: { OR: [{ recipientId: userId }, { actorId: userId }] }, orderBy }),
    posts: await prisma.oOTDPost.findMany({ where: { userId: members }, orderBy }),
    tags: await prisma.oOTDPostProduct.findMany({ where: { productId }, orderBy }),
    comments: await prisma.oOTDComment.findMany({ where: { userId: members }, orderBy }),
    likes: await prisma.oOTDLike.findMany({ where: { userId: members }, orderBy }),
    reviews: await prisma.review.findMany({ where: { productId }, orderBy }),
    questions: await prisma.question.findMany({ where: { productId }, orderBy }),
    answers: await prisma.answer.findMany({ where: { userId: actorId }, orderBy }),
    pending: await prisma.verificationCode.findMany({
      where: { email: { in: [user.email, user.email.toUpperCase(), similar] } }, orderBy,
    }),
    consents: await prisma.userConsent.findMany({ where: { userId }, orderBy }),
    campaigns: await prisma.couponCampaign.findMany({ where: { creatorId: actorId } }),
    batches: await prisma.couponIssuanceBatch.findMany({ where: { actorId }, orderBy }),
    coupons: await prisma.userCouponGrant.findMany({ where: { userId } }),
    audit: await prisma.benefitAdminAudit.findMany({ where: { actorId } }),
    points: await prisma.pointLedgerEntry.findMany({ where: { userId } }),
    orders: await prisma.order.findMany({
      where: { userId }, orderBy, include: {
        reservations: { orderBy }, paymentAttempt: { include: { events: { orderBy }, reviewRecords: { orderBy } } },
      },
    }),
  };
}

async function pendingOrders({ order, variantId }: Fixture) {
  await prisma.order.create({ data: order });
  return prisma.order.create({ data: {
    ...order, reservationStatus: "ACTIVE", reservationExpiresAt: new Date(Date.now() + 3600000),
    reservations: { create: { variantId, quantity: 2 } },
  } });
}

describe.skipIf(!fullSchema)("회원 탈퇴와 거래 기록 분리", () => {
  it("비밀번호와 Google 전용 회원의 개인정보를 각각 지우고 거래·동의·혜택과 타인 자료를 그대로 둔다", async () => {
    const addresses = new Set<string>();
    for (const byPassword of [true, false]) {
      const f = await seed(byPassword);
      const { user, userId, actorId, handle, request, productId, similar } = f;
      const login = async () => {
        const identity = byPassword ? await authorizeCredentials(user.email, password, randomUUID()) : { id: "google", email: user.email };
        if (!identity) throw new Error("시험 로그인 실패");
        const token = await signInSessionToken({ email: user.email }, identity, { provider: byPassword ? "credentials" : "google" });
        if (!token) throw new Error("시험 로그인 토큰 생성 실패");
        expect(await refreshSessionToken({ ...token })).toMatchObject({ id: userId });
        return token;
      };
      const tokens = [await login(), await login()];
      const before = await snapshot(f);
      expect(before.consents).toHaveLength(byPassword ? 3 : 0);
      expect(await getPublicProfile(handle, null)).toMatchObject({ id: userId });
      const start = Date.now();
      expect(await withdrawAccount(request)).toEqual({ ok: true, value: { userId, cleanupPending: true } });
      const end = Date.now();
      const after = await snapshot(f);
      const removed = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      expect(removed).toMatchObject({
        name: "", avatar: null, handle: null, emailVerified: false, onboardingCompletedAt: null,
        email: expect.stringMatching(/^[^@]+@account\.invalid$/),
      });
      expect(removed.passwordHash).toBeTruthy();
      expect(removed.passwordHash).not.toBe(user.passwordHash);
      expect(hasPassword(removed.passwordHash)).toBe(false);
      addresses.add(removed.email);
      for (const token of tokens) expect(await refreshSessionToken(token)).toBeNull();
      expect(await getPublicProfile(handle, null)).toBeNull();
      expect(after.consents).toHaveLength(before.consents.length + 1);
      const [event] = after.consents.filter(c => c.source === ACCOUNT_WITHDRAWAL_SOURCE);
      expect(event).toMatchObject({ userId, source: "ACCOUNT_WITHDRAWAL", action: "WITHDRAW", documentVersionId: f.termsId });
      expect(event.occurredAt.getTime()).toBeGreaterThanOrEqual(start);
      expect(event.occurredAt.getTime()).toBeLessThanOrEqual(end);
      const posts = before.posts.filter(row => row.userId === actorId);
      const questions = before.questions.filter(row => row.userId === actorId);
      expect(after).toEqual({
        ...before,
        members: before.members.map(row => row.id === userId ? removed : row),
        product: { ...before.product, rating: 5, reviewCount: 1, updatedAt: expect.any(Date) },
        settings: [], proof: [], wishlist: [], cart: [], recent: [], follow: [], notices: [], comments: [], likes: [],
        posts, tags: before.tags.filter(row => row.postId === posts[0].id),
        questions, answers: before.answers.filter(row => row.questionId === questions[0].id),
        reviews: before.reviews.filter(row => row.userId === actorId),
        pending: before.pending.filter(row => row.email === similar),
        batches: before.batches.map(row => row.targetEmail === similar ? row : { ...row, targetEmail: null }),
        consents: expect.arrayContaining([...before.consents, event]),
      });
      expect(revalidatePath).toHaveBeenCalledWith(`/product/${productId}`);
      expect(revalidateTag).toHaveBeenCalledWith("products", { expire: 0 });
      await prisma.user.update({ where: { id: actorId }, data: { handle } });
      expect(await getPublicProfile(handle, null)).toMatchObject({ id: actorId });
      const again = await prisma.user.create({
        data: { id: own(owned.users), email: user.email, name: "재가입" },
        include: { orders: true, consents: true, couponGrants: true, pointEntries: true },
      });
      expect(again.id).not.toBe(userId);
      expect(again).toMatchObject({ orders: [], consents: [], couponGrants: [], pointEntries: [] });
    }
    expect(addresses.size).toBe(2);
  }, 30000);

  it.each(["비밀번호", "Google 전용"])("%s 회원의 마지막 철회 기록 삽입 실패 시 주문·재고·개인정보·평점을 모두 되돌린다", async method => {
    const f = await seed(method === "비밀번호");
    await pendingOrders(f);
    const before = await snapshot(f);
    failure.userId = f.userId;
    await expect(withdrawAccount(f.request)).rejects.toBe(failure.error);
    expect(await snapshot(f)).toEqual(before);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  }, 15000);

  it("결제 시도 없는 주문만 취소하고 예약한 수량만 한 번 반환한다", async () => {
    const f = await seed(false);
    await pendingOrders(f);
    const before = await snapshot(f);
    expect(await withdrawAccount(f.request)).toMatchObject({ ok: true });
    expect(await withdrawAccount(f.request)).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
    const after = await snapshot(f);
    expect(after.product.variants[0].stock).toBe(5);
    expect(after.orders).toEqual(before.orders.map(row => {
      if (row.status !== "PENDING") return row;
      const cancelled = { ...row, status: "CANCELLED", updatedAt: expect.any(Date) };
      return row.reservationStatus === "NONE" ? cancelled : {
        ...cancelled, reservationStatus: "RELEASED", reservationReleasedAt: expect.any(Date), reservationReleaseReason: "CANCELLED",
      };
    }));
  }, 15000);

  it.each(["CREATED", "PENDING", "REQUIRES_REVIEW", "FAILED", "검토 사유", "REVIEW", "REJECTED"] as const)(
    "결제 중이거나 확인할 문제가 있으면 아무 자료도 바꾸지 않는다 (%s)", async problem => {
      const f = await seed(true);
      const pending = await pendingOrders(f);
      if (problem === "REVIEW" || problem === "REJECTED") {
        await prisma.paymentEvent.updateMany({ where: { attemptId: f.attempt.id }, data: { result: problem } });
      } else if (problem === "검토 사유" || problem === "FAILED") {
        await prisma.paymentAttempt.update({
          where: { id: f.attempt.id },
          data: problem === "검토 사유" ? { reviewReason: "확인 필요" } : { status: problem },
        });
      } else {
        await prisma.paymentAttempt.create({ data: {
          orderId: pending.id, status: problem, provider: "test", amountMinor: 13000, currency: "AED",
        } });
      }
      const before = await snapshot(f);
      expect(await withdrawAccount(f.request)).toEqual({ ok: false, error: "ORDER_IN_PROGRESS" });
      expect(await snapshot(f)).toEqual(before);
    }, 15000,
  );
});

describe.skipIf(!enabled)("주문 기능 준비 표시가 꺼진 두 구조", () => {
  it.each<{ label: string; statuses: OrderStatus[] }>([
    { label: "주문이 없으면 탈퇴한다", statuses: [] },
    { label: "결제·취소가 끝난 주문을 그대로 두고 탈퇴한다", statuses: ["PAID", "CANCELLED"] },
    { label: "미결 주문이 하나라도 있으면 탈퇴를 거절한다", statuses: ["PAID", "PENDING"] },
  ])("$label", async ({ statuses }) => {
    vi.mocked(commerce.commerceSchemaReady).mockReturnValue(false);
    const { user, request } = await member();
    const userId = user.id;
    const termsId = await currentTerms();
    for (const status of statuses) {
      await prisma.$executeRaw`
        INSERT INTO "Order" ("id", "userId", "items", "subtotal", "shipping", "total", "status", "idempotencyKey", "createdAt", "updatedAt")
        VALUES (${randomUUID()}, ${userId}, '[{"quantity":1}]'::jsonb, 100, 10, 110, ${status}::"OrderStatus", ${randomUUID()}, NOW(), NOW())
      `;
    }
    const orders = () => prisma.order.findMany({ where: { userId }, select: commerce.legacyOrderSelect, orderBy });
    const before = await orders();
    expect(before).toHaveLength(statuses.length);
    const result = await withdrawAccount(request);
    expect(await orders()).toEqual(before);
    const consents = await prisma.userConsent.findMany({ where: { userId } });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (statuses.includes("PENDING")) {
      expect(result).toEqual({ ok: false, error: "ORDER_IN_PROGRESS" });
      expect(consents).toEqual([]);
      expect(after).toEqual(user);
    } else {
      expect(result).toEqual({ ok: true, value: { userId, cleanupPending: true } });
      expect(consents).toEqual([expect.objectContaining({ documentVersionId: termsId, action: "WITHDRAW", source: "ACCOUNT_WITHDRAWAL" })]);
      expect(after.email).toMatch(/@account\.invalid$/);
    }
  });
});
