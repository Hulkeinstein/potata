// @vitest-environment node
import "next/dist/server/node-environment-baseline";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { workAsyncStorage, type WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as verify } from "@/app/api/auth/verify/route";
import { PUT as cart } from "@/app/api/cart/route";
import { POST as post } from "@/app/api/ootd/route";
import { POST as comment } from "@/app/api/ootd/[id]/comments/route";
import { POST as like } from "@/app/api/ootd/[id]/like/route";
import { POST as ask } from "@/app/api/products/[id]/questions/route";
import { POST as answer } from "@/app/api/products/[id]/questions/[questionId]/answers/route";
import { POST as review } from "@/app/api/products/[id]/reviews/route";
import { POST as recent } from "@/app/api/recents/route";
import { POST as follow } from "@/app/api/users/[id]/follow/route";
import { POST as avatar } from "@/app/api/users/me/avatar/route";
import { PATCH as handle } from "@/app/api/users/me/handle/route";
import { PATCH as onboard } from "@/app/api/users/me/onboarding/route";
import { PATCH as settings } from "@/app/api/users/me/settings/route";
import { POST as wishlist } from "@/app/api/wishlist/route";
import { changePassword, revokeSessions } from "./account-security";
import { accountSecurityErrorResponse } from "./account-security-api";
import { withdrawAccount } from "./account-withdrawal";
import { refreshSessionToken, syncOAuthUser } from "./auth-providers";
import { grantPoints, issueCoupon, previewAudience } from "./benefits/admin-service";
import { ACCOUNT_WITHDRAWAL_SOURCE } from "./member-write";
import { LEGAL_VERSION, legalDocumentUpsert } from "./onboarding";
import { normalizeOrderInput } from "./order-contract";
import { cancelReservedOrder, createReservedOrder, expireOrderReservations } from "./order-service";
import { beginPaymentAttempt } from "./payment-service";
import { hasPassword } from "./password";
import { prisma } from "./prisma";
import { resetRateLimitsForTests } from "./rate-limit";
import { sessionStamp } from "./session-stamp";
import { createSignupPendingToken, SIGNUP_PENDING_COOKIE } from "./signup-pending";

const { auth, upload, remove, send } = vi.hoisted(() => ({
  send: vi.fn().mockResolvedValue({ success: true }),
  auth: vi.fn(), upload: vi.fn(), remove: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: send }));
vi.mock("@/lib/supabase-storage", () => ({
  uploadOOTDImage: upload, uploadReviewImage: upload, uploadProfileImage: upload,
  removeOOTDImagesByUrl: remove, removeReviewImagesByUrl: remove, removeProfileImagesByUrl: remove,
}));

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

async function hasCommerceColumns() {
  const columns = await prisma.$queryRaw<{ column_name: string }[]>`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'Order' AND column_name IN ('id', 'reservationStatus')`;
  expect(columns).toContainEqual({ column_name: "id" });
  return columns.some(row => row.column_name === "reservationStatus");
}
const full = enabled && await hasCommerceColumns();

type Tx = Prisma.TransactionClient;
type Task<T> = () => Promise<T>;

// 관찰용 연결을 추가하지 않고 잠금을 쥔 연결에서 직접 차단한 요청만 찾는다.
async function waitForLock(tx: Tx, target: "User" | "Order") {
  const deadline = performance.now() + 3500;
  while (performance.now() < deadline) {
    await tx.$queryRaw`SELECT 1 FROM pg_stat_clear_snapshot()`;
    const rows = await tx.$queryRaw<{ query: string }[]>`
      SELECT query FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
        AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
    if (rows.some(row => row.query.includes(`"${target}"`))) return;
  }
  throw new Error(`${target} 잠금을 기다리는 두 번째 요청을 확인하지 못했습니다.`);
}

// 첫 요청의 실제 DB 문장과 격리 수준은 유지하고, 잠금을 잡은 직후에만 두 번째 요청을 출발시킨다.
async function overlap<A, B>(
  first: Task<A>, second: Task<B>, point: "회원" | "상대" | "동시 저장" | "주문" | "만료" | "Google" = "회원",
  inspect?: (tx: Tx) => Promise<void>,
): Promise<[A, B]> {
  const transact = prisma.$transaction.bind(prisma);
  const queues = globalThis as typeof globalThis & { memberWriteQueues?: Map<string, Set<() => void>> };
  const original = queues.memberWriteQueues;
  let pending: Promise<PromiseSettledResult<B>> | undefined;
  let observed = false;
  const pause = async (tx: Tx) => {
    // 두 번째 요청은 다른 서버에서 온 것처럼 분리해야 실제 DB 잠금 대기를 관찰할 수 있다.
    queues.memberWriteQueues = new Map();
    // 첫 요청이 끝나기 전에 거절돼도 아래에서 원래 예외를 다시 받는다.
    pending = second().then(
      value => ({ status: "fulfilled", value }),
      reason => ({ status: "rejected", reason }),
    );
    if (point === "동시 저장") {
      // 첫 요청이 잠금을 놓기 전에 두 번째 요청이 끝나고 첫 연결도 살아 있어야 한다.
      await pending;
      await tx.$queryRaw`SELECT 1`;
    } else {
      await waitForLock(tx, point === "주문" || point === "만료" ? "Order" : "User");
    }
    observed = true;
  };
  const spy = vi.spyOn(prisma, "$transaction").mockImplementationOnce((operation, options) =>
    transact(async tx => {
      let statement = 0;
      const monitored = new Proxy(tx, {
        get(target, key) {
          if (key !== "$queryRaw") return Reflect.get(target, key);
          return async (...args: Parameters<Tx["$queryRaw"]>) => {
            const rows = await tx.$queryRaw(...args);
            statement++;
            const query = args[0];
            const shared = "text" in query && query.text.includes("FOR KEY SHARE");
            if ((point === "회원" && statement === 1) || (point === "주문" && statement === 2)
              || ((point === "상대" || point === "동시 저장") && shared)) await pause(tx);
            return rows;
          };
        },
      });
      const result = await operation(monitored);
      // 별도 잠금 조회가 없는 저장은 갱신 직후 확정 전에 멈춘다.
      if (point === "만료" || point === "Google") await pause(tx);
      await inspect?.(tx);
      return result;
    }, options));
  try {
    const a = await first();
    if (!pending || !observed) throw new Error("잠금 대기 전에 첫 요청이 끝났습니다.");
    const result = await pending;
    if (result.status === "rejected") throw result.reason;
    return [a, result.value];
  } finally {
    spy.mockRestore();
    await pending;
    queues.memberWriteQueues = original;
  }
}

// Next 서버 없이도 실제 캐시 무효화 함수가 요청별로 변경 목록을 기록하게 한다.
function inRequest<T>(run: Task<T>) {
  return workAsyncStorage.run({ incrementalCache: {} } as WorkStore, run);
}

const password = "race-password";
function fixture(passwordHash: string) {
  const id = randomUUID();
  const otherId = randomUUID();
  const email = `${id}@example.test`;
  const otherEmail = `${otherId}@example.test`;
  const account = {
    sessionStamp: sessionStamp(id, passwordHash),
    userId: id, shownEmail: email, signInId: randomUUID(), googleAuthTime: undefined,
    confirmation: { method: "password" as const, currentPassword: password },
  };
  return {
    id, otherId, email, otherEmail, account, passwordHash, productId: randomUUID(), campaignId: randomUUID(),
    documents: [randomUUID(), randomUUID(), randomUUID()],
    oldPhoto: `https://example.test/${id}/old.png`, newPhoto: `https://example.test/${id}/new.png`,
    withdraw: () => inRequest(() => withdrawAccount(account)),
  };
}
type Fixture = ReturnType<typeof fixture>;
let f: Fixture;

function signIn(other = false) {
  auth.mockResolvedValue({ user: other ? { id: f.otherId, email: f.otherEmail } : { id: f.id, email: f.email } });
}

function body(data: unknown = {}, method = "POST") {
  return new NextRequest("https://example.test/api", data instanceof FormData
    ? { method, body: data }
    : { method, body: JSON.stringify(data), headers: { "Content-Type": "application/json" } });
}
const context = (id: string) => ({ params: Promise.resolve({ id }) });
async function photo(field: string) {
  const form = new FormData();
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "white" } }).png().toBuffer();
  form.append(field, new Blob([new Uint8Array(png)], { type: "image/png" }), "photo.png");
  return form;
}

async function assertWithdrawn() {
  const userId = f.id;
  expect(await prisma.userConsent.findMany({
    where: { userId, source: ACCOUNT_WITHDRAWAL_SOURCE }, select: { action: true },
  })).toEqual([{ action: "WITHDRAW" }]);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  expect(user).toMatchObject({ handle: null, avatar: null, name: "", onboardingCompletedAt: null, emailVerified: false });
  expect(user.email).toMatch(/@account\.invalid$/);
  expect(hasPassword(user.passwordHash)).toBe(false);
  expect(await prisma.notification.count({ where: { OR: [{ actorId: userId }, { recipientId: userId }] } })).toBe(0);
}

describe.skipIf(!full)("탈퇴와 저장의 잠금 순서", () => {
  beforeEach(async () => {
    vi.stubEnv("AUTH_SECRET", "withdrawal-races-test-only");
    f = fixture(await bcrypt.hash(password, 4));
    resetRateLimitsForTests();
    vi.stubEnv("ADMIN_EMAILS", f.otherEmail);
    vi.stubEnv("COMMERCE_SCHEMA_READY", "true");
    vi.stubEnv("COMMERCE_ORDERS_ENABLED", "true");
    vi.stubEnv("ORDER_RESERVATION_TTL_MINUTES", "15");
    signIn();
    upload.mockResolvedValue({ publicUrl: f.newPhoto });
    const profile = { name: "회원", emailVerified: true, onboardingCompletedAt: new Date() };
    await prisma.user.createMany({ data: [
      { ...profile, id: f.id, email: f.email, passwordHash: f.passwordHash, avatar: f.oldPhoto },
      { ...profile, id: f.otherId, email: f.otherEmail },
    ] });
    await prisma.product.create({ data: {
      id: f.productId, name: "상품", brand: "QA", price: 100, imageUrl: "/qa.jpg", category: "Top",
      variants: { create: [{ stock: 5 }, { stock: 5, size: "L" }] },
    } });
    // 공용 약관이 없을 때만 이번 시험 소유의 id로 만든다.
    for (const [i, type] of (["TERMS", "PRIVACY", "MARKETING"] as const).entries()) {
      const spec = legalDocumentUpsert(type);
      await prisma.legalDocumentVersion.upsert({ ...spec, create: { ...spec.create, id: f.documents[i] } });
    }
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    await prisma.$transaction([
      prisma.paymentAttempt.deleteMany({ where: { order: { userId: f.id } } }),
      prisma.order.deleteMany({ where: { userId: f.id } }),
      prisma.pointLedgerEntry.deleteMany({ where: { userId: f.id } }),
      prisma.userCouponGrant.deleteMany({ where: { campaignId: f.campaignId } }),
      prisma.couponIssuanceBatch.deleteMany({ where: { campaignId: f.campaignId } }),
      prisma.couponCampaign.deleteMany({ where: { id: f.campaignId } }),
      prisma.verificationCode.deleteMany({ where: { email: f.email } }),
      prisma.user.deleteMany({ where: { OR: [{ id: { in: [f.id, f.otherId] } }, { email: f.email }] } }),
      prisma.product.deleteMany({ where: { id: f.productId } }),
      prisma.legalDocumentVersion.deleteMany({ where: { id: { in: f.documents }, consents: { none: {} } } }),
    ]);
  });

  const routes = [
    "글", "댓글", "남의 댓글", "좋아요", "남의 좋아요", "팔로우", "받은 팔로우", "리뷰", "문의",
    "관리자 답변", "장바구니", "찜", "최근 피팅", "설정", "핸들", "온보딩", "프로필 사진",
  ] as const;

  async function prepare(name: typeof routes[number]): Promise<{
    run: Task<Response>; count: (tx: Tx) => Promise<number>; target?: boolean;
  }> {
    const { id: userId, otherId, productId } = f;
    const where = { userId };
    const nextHandle = "qa_" + userId.slice(0, 8);
    const content = "상품에 대한 내용입니다.";
    switch (name) {
      case "글": {
        const form = await photo("images");
        return { run: () => post(body(form)), count: tx => tx.oOTDPost.count({ where }) };
      }
      case "댓글":
      case "남의 댓글":
      case "좋아요":
      case "남의 좋아요": {
        const target = name.startsWith("남의");
        signIn(target);
        const { id: postId } = await prisma.oOTDPost.create({ data: { userId: target ? userId : otherId } });
        const pair = { postId, userId: target ? otherId : userId };
        return name.endsWith("댓글")
          ? { target, run: () => comment(body({ content }), context(postId)), count: tx => tx.oOTDComment.count({ where: pair }) }
          : { target, run: () => like(body(), context(postId)), count: tx => tx.oOTDLike.count({ where: pair }) };
      }
      case "팔로우":
      case "받은 팔로우": {
        const target = name === "받은 팔로우";
        signIn(target);
        const pair = { followerId: target ? otherId : userId, followingId: target ? userId : otherId };
        return { target, run: () => follow(body(), context(pair.followingId)), count: tx => tx.follow.count({ where: pair }) };
      }
      case "리뷰": {
        await prisma.order.create({ data: { userId, status: "PAID", items: [{ productId }], subtotal: 100, shipping: 0, total: 100 } });
        const form = await photo("images");
        form.set("rating", "4");
        return { run: () => review(body(form), context(productId)), count: tx => tx.review.count({ where }) };
      }
      case "문의":
        return { run: () => ask(body({ content }), context(productId)), count: tx => tx.question.count({ where }) };
      case "관리자 답변": {
        signIn(true);
        const { id: questionId } = await prisma.question.create({ data: { userId, productId, content } });
        return {
          target: true, run: () => answer(body({ content }), { params: Promise.resolve({ id: productId, questionId }) }),
          count: tx => tx.answer.count({ where: { questionId } }),
        };
      }
      case "장바구니":
        return { run: () => cart(body({ items: [{ productId, quantity: 1 }] }, "PUT")), count: tx => tx.cartItem.count({ where }) };
      case "찜":
        return { run: () => wishlist(body({ productId })), count: tx => tx.wishlistItem.count({ where }) };
      case "최근 피팅":
        return { run: () => recent(body({ productId })), count: tx => tx.recentTryOn.count({ where }) };
      case "설정":
        return { run: () => settings(body({ heightCm: 170 }, "PATCH")), count: tx => tx.userSettings.count({ where }) };
      case "핸들":
        return { run: () => handle(body({ handle: nextHandle }, "PATCH")), count: tx => tx.user.count({ where: { id: userId, handle: nextHandle } }) };
      case "온보딩": {
        await prisma.user.update({ where: { id: userId }, data: { onboardingCompletedAt: null } });
        const profile = {
          name: "새 이름", handle: nextHandle, termsAccepted: true, privacyAccepted: true, marketingAccepted: false,
          termsVersion: LEGAL_VERSION, privacyVersion: LEGAL_VERSION,
        };
        return { run: () => onboard(body(profile, "PATCH")), count: tx => tx.userSettings.count({ where }) };
      }
      case "프로필 사진": {
        const form = await photo("image");
        return { run: () => avatar(body(form)), count: tx => tx.user.count({ where: { id: userId, avatar: f.newPhoto } }) };
      }
    }
  }

  describe.each(routes)("%s 저장", name => {
    it("저장을 기다린 탈퇴는 방금 저장된 자료까지 지운다", async () => {
      const route = await prepare(name);
      const [saved, withdrawn] = await overlap(() => inRequest(route.run), f.withdraw, route.target ? "상대" : "회원", async tx => {
        expect(await route.count(tx)).toBe(1);
      });
      expect(saved.ok).toBe(true);
      expect(withdrawn.ok).toBe(true);
      await assertWithdrawn();
      expect(await route.count(prisma)).toBe(0);
      if (name === "온보딩") {
        expect(await prisma.userConsent.count({ where: { userId: f.id, source: "ONBOARDING_PROFILE" } })).toBe(3);
      }
    }, 15000);

    it("탈퇴를 기다린 저장은 거절되고 새로 올린 사진만 지운다", async () => {
      const route = await prepare(name);
      if (name === "리뷰") {
        await prisma.review.create({ data: { userId: f.id, productId: f.productId, rating: 3, imageUrls: [f.oldPhoto] } });
      }
      const [withdrawn, saved] = await overlap(f.withdraw, () => inRequest(route.run));
      expect(withdrawn.ok).toBe(true);
      expect(saved.status).toBe(route.target ? 404 : 401);
      await assertWithdrawn();
      expect(await route.count(prisma)).toBe(0);
      expect(await prisma.userConsent.count({ where: { userId: f.id } })).toBe(1);
      if (name === "프로필 사진" || name === "글" || name === "리뷰") {
        expect(upload).toHaveBeenCalledOnce();
        expect(remove.mock.calls).toEqual(name === "프로필 사진" ? [[f.id, [f.newPhoto]]] : [[[f.newPhoto]]]);
      }
    }, 15000);
  });

  it("동시 탈퇴는 한 번만 확정하고 뒤 요청은 로그인 만료로 처리한다", async () => {
    const [first, second] = await overlap(f.withdraw, f.withdraw);
    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
    await assertWithdrawn();
  });

  it("팔로우 상대의 장바구니가 팔로우 확정 전에 저장된다", async () => {
    const incoming = await prepare("받은 팔로우");
    const basket = await prepare("장바구니");
    const [followed, saved] = await overlap(incoming.run, () => {
      signIn();
      return basket.run();
    }, "동시 저장", async tx => {
      expect(await basket.count(tx)).toBe(1);
    });
    expect(followed.ok).toBe(true);
    expect(saved.ok).toBe(true);
    expect(await incoming.count(prisma)).toBe(1);
  }, 15000);

  it("전체 쿠폰 발급이 끝나기 전에 대상 회원의 장바구니 저장이 끝난다", async () => {
    const { campaignId, otherId } = f;
    const reason = "전체 발급 시험";
    await prisma.couponCampaign.create({ data: {
      id: campaignId, name: "시험", ratePercent: 10, minOrderAed: 100, maxDiscountAed: 50,
      scope: "ALL_PRODUCTS", reason, creatorId: otherId,
    } });
    const audience = "ALL_VERIFIED_USERS";
    const { count, token } = await previewAudience(campaignId, audience);
    const basket = await prepare("장바구니");
    const [batch, saved] = await overlap(() => issueCoupon(otherId, {
      campaignId, reason, audience, confirmedCount: count, confirmedToken: token, idempotencyKey: randomUUID(),
    }), basket.run, "동시 저장");
    expect(saved.ok).toBe(true);
    expect(await basket.count(prisma)).toBe(1);
    expect(batch.status).toBe("COMPLETED");
    expect(await prisma.userCouponGrant.count({ where: { campaignId, userId: f.id } })).toBe(1);
  }, 15000);

  it("팔로우 상대의 탈퇴는 기다린 뒤 새 팔로우와 알림까지 지운다", async () => {
    const incoming = await prepare("받은 팔로우");
    const [saved, withdrawn] = await overlap(incoming.run, f.withdraw, "상대", async tx => {
      expect(await incoming.count(tx)).toBe(1);
      expect(await tx.notification.count({ where: { recipientId: f.id, actorId: f.otherId, type: "FOLLOW" } })).toBe(1);
    });
    expect(saved.ok).toBe(true);
    expect(withdrawn.ok).toBe(true);
    await assertWithdrawn();
    expect(await incoming.count(prisma)).toBe(0);
  }, 15000);

  it("두 회원이 서로 팔로우해도 양쪽 관계와 알림이 한 번씩 만들어진다", async () => {
    const [a, b] = await overlap(() => follow(body(), context(f.otherId)), () => {
      signIn(true);
      return follow(body(), context(f.id));
    }, "동시 저장");
    expect([a.status, b.status]).toEqual([200, 200]);
    for (const [followerId, followingId] of [[f.id, f.otherId], [f.otherId, f.id]]) {
      expect(await prisma.follow.count({ where: { followerId, followingId } })).toBe(1);
      expect(await prisma.notification.count({ where: { actorId: followerId, recipientId: followingId, type: "FOLLOW" } })).toBe(1);
    }
  });

  it.each(["비밀번호 변경", "같은 비밀번호로 로그아웃", "Google 로그아웃"])(
    "로그인 확인 뒤 %s이 끝나면 이전 요청은 자료를 지우지 못한다", async name => {
      const where = { id: f.id };
      const google = name === "Google 로그아웃";
      if (google) await prisma.user.update({ where, data: { passwordHash: null } });
      const request = google ? {
        ...f.account, confirmation: { method: "google" as const }, googleAuthTime: Math.floor(Date.now() / 1000),
        sessionStamp: sessionStamp(f.id, null),
      } : f.account;
      const token = { id: f.id, sessionStamp: request.sessionStamp, signInId: request.signInId, signedInAt: Date.now() / 1000 };
      expect(await refreshSessionToken(token)).toEqual(token);
      const changed = name === "비밀번호 변경"
        ? await changePassword({ ...request, newPassword: "changed-password" })
        : await revokeSessions(request);
      expect(changed.ok).toBe(true);
      const before = await prisma.user.findUniqueOrThrow({ where });
      expect(await refreshSessionToken(token)).toBeNull();
      expect(await inRequest(() => withdrawAccount(request))).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
      expect(await prisma.user.findUniqueOrThrow({ where })).toEqual(before);
      expect(await prisma.userConsent.count({ where: { userId: f.id } })).toBe(0);
    },
  );

  const pendingCount = (tx: Tx) => tx.verificationCode.count({ where: { email: f.email } });
  const register = () => signup(body({ email: f.email, password }));
  const googleLogin = () => syncOAuthUser({ email: f.email, name: "Google 회원" });

  async function pendingRequest() {
    const code = "12345678";
    // 인증 자체의 경합만 확인하도록 비밀번호 변경 경합은 분리한다.
    const entry = await prisma.verificationCode.create({ data: {
      email: f.email, name: "인증 회원", passwordHash: f.passwordHash, code, expiresAt: new Date(Date.now() + 600000),
    } });
    const request = body({ email: f.email, code });
    request.cookies.set(SIGNUP_PENDING_COOKIE, createSignupPendingToken(entry.id));
    return () => verify(request);
  }

  describe.each(["가입", "이메일 인증"])("%s 대기 기록", name => {
    beforeEach(async () => {
      await prisma.user.update({ where: { id: f.id }, data: { emailVerified: false } });
    });

    it("저장이 먼저 끝나면 탈퇴 뒤 대기 기록이 없다", async () => {
      const save = name === "가입" ? register : await pendingRequest();
      const [saved, withdrawn] = await overlap(save, f.withdraw, "회원", async tx => {
        expect(await pendingCount(tx)).toBe(name === "가입" ? 1 : 0);
        expect(await tx.user.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({
          emailVerified: name === "이메일 인증",
        });
      });
      expect(saved.status).toBe(200);
      expect(withdrawn.ok).toBe(true);
      await assertWithdrawn();
      expect(await pendingCount(prisma)).toBe(0);
      expect(send).toHaveBeenCalledTimes(name === "가입" ? 1 : 0);
    }, 15000);

    it("탈퇴를 기다린 요청은 거절하고 재가입은 새 회원으로만 받는다", async () => {
      const save = name === "가입" ? register : await pendingRequest();
      const [withdrawn, saved] = await overlap(f.withdraw, save);
      expect(withdrawn.ok).toBe(true);
      expect(saved.status).toBe(name === "가입" ? 409 : 404);
      expect(await saved.json()).toEqual({ success: false, error: name === "가입"
        ? "다시 회원가입을 시도해주세요." : "인증 요청을 찾을 수 없습니다. 다시 회원가입을 시도해주세요." });
      expect(await pendingCount(prisma)).toBe(0);
      expect(send).not.toHaveBeenCalled();
      if (name === "가입") {
        expect((await register()).status).toBe(200);
        const fresh = await prisma.user.findUniqueOrThrow({ where: { email: f.email } });
        expect(fresh.id).not.toBe(f.id);
        expect(fresh.emailVerified).toBe(false);
        expect(await pendingCount(prisma)).toBe(1);
        expect(send).toHaveBeenCalledOnce();
      }
      await assertWithdrawn();
    }, 15000);
  });

  it("Google 저장을 기다린 탈퇴는 그 이메일의 대기 기록까지 지운다", async () => {
    await pendingRequest();
    // 자동 확정되는 upsert 한 문장만 감싸 실제 행 잠금을 확정 직전까지 유지한다.
    const upsert = vi.spyOn(prisma.user, "upsert").mockImplementationOnce(args =>
      prisma.$transaction(tx => tx.user.upsert(args)) as ReturnType<typeof prisma.user.upsert>);
    try {
      const [login, withdrawn] = await overlap(googleLogin, f.withdraw, "Google", async tx => {
        expect(await pendingCount(tx)).toBe(1);
      });
      expect(login.userId).toBe(f.id);
      expect(withdrawn.ok).toBe(true);
      await assertWithdrawn();
      expect(await pendingCount(prisma)).toBe(0);
    } finally {
      upsert.mockRestore();
    }
  }, 15000);

  it("탈퇴를 기다린 Google 로그인은 같은 이메일로 새 회원을 만든다", async () => {
    await pendingRequest();
    const [withdrawn, login] = await overlap(f.withdraw, googleLogin);
    expect(withdrawn.ok).toBe(true);
    expect(login.userId).not.toBe(f.id);
    expect(await prisma.user.findUniqueOrThrow({ where: { email: f.email } })).toMatchObject({
      id: login.userId, emailVerified: true, name: "Google 회원",
    });
    await assertWithdrawn();
    expect(await pendingCount(prisma)).toBe(0);
  }, 15000);

  describe.each(["비밀번호 변경", "모든 기기 로그아웃"])("%s", name => {
    const next = "new-race-password";
    const save = () => name === "비밀번호 변경" ? changePassword({ ...f.account, newPassword: next }) : revokeSessions(f.account);

    it("먼저 바뀐 인증 정보로 인해 이전 탈퇴 확인은 409가 된다", async () => {
      const [saved, withdrawn] = await overlap(save, f.withdraw);
      expect(saved.ok).toBe(true);
      expect(withdrawn).toEqual({ ok: false, error: "ACCOUNT_CHANGED" });
      if (!withdrawn.ok && withdrawn.error === "ACCOUNT_CHANGED") expect(accountSecurityErrorResponse(withdrawn.error).status).toBe(409);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: f.id } });
      expect(await bcrypt.compare(name === "비밀번호 변경" ? next : password, user.passwordHash!)).toBe(true);
      expect(await prisma.userConsent.count({ where: { userId: f.id } })).toBe(0);
    }, 15000);

    it("탈퇴 뒤 인증 정보 덮어쓰기는 401로 거절한다", async () => {
      const [withdrawn, saved] = await overlap(f.withdraw, save);
      expect(withdrawn.ok).toBe(true);
      expect(saved).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
      if (!saved.ok) expect(accountSecurityErrorResponse(saved.error).status).toBe(401);
      await assertWithdrawn();
    }, 15000);
  });

  describe.each(["쿠폰 발급", "포인트 지급"])("%s", name => {
    async function prepareGrant() {
      const { otherId, campaignId, email } = f;
      const input = { email, reason: "지급 시험", idempotencyKey: randomUUID() };
      if (name === "포인트 지급") return () => grantPoints(otherId, { ...input, amount: 10 });
      await prisma.couponCampaign.create({ data: {
        id: campaignId, name: "시험", ratePercent: 10, minOrderAed: 100, maxDiscountAed: 50,
        scope: "ALL_PRODUCTS", reason: input.reason, creatorId: otherId,
      } });
      const { count, token } = await previewAudience(campaignId, "INDIVIDUAL", email);
      expect(count).toBe(1);
      return () => issueCoupon(otherId, {
        ...input, campaignId, audience: "INDIVIDUAL", confirmedCount: count, confirmedToken: token,
      });
    }

    async function checkGrants(count: number) {
      const where = { userId: f.id };
      expect(await prisma.pointLedgerEntry.count({ where })).toBe(name === "포인트 지급" ? count : 0);
      expect(await prisma.userCouponGrant.count({ where })).toBe(name === "쿠폰 발급" ? count : 0);
      const batches = await prisma.couponIssuanceBatch.findMany({ where: { campaignId: f.campaignId }, select: { targetEmail: true } });
      expect(batches).toEqual(name === "쿠폰 발급" && count ? [{ targetEmail: null }] : []);
    }

    it("먼저 지급한 혜택은 남고 대상 이메일만 사라진다", async () => {
      const grant = await prepareGrant();
      const [, withdrawn] = await overlap(async () => { await grant(); }, f.withdraw);
      expect(withdrawn.ok).toBe(true);
      await assertWithdrawn();
      await checkGrants(1);
    });

    it("탈퇴 뒤에는 대상 없음으로 거절하고 혜택을 남기지 않는다", async () => {
      const grant = await prepareGrant();
      const [withdrawn, result] = await overlap(f.withdraw, async () => grant().catch((error: unknown) => error));
      expect(withdrawn.ok).toBe(true);
      await assertWithdrawn();
      await checkGrants(0);
      // 쿠폰은 미리 본 대상이 달라진 것이므로 다시 미리보기로 돌려보낸다.
      expect(result).toMatchObject(name === "쿠폰 발급"
        ? { message: expect.stringContaining("다시 미리보기") }
        : { status: 404, code: "TARGET_GONE" });
    });
  });

  const reserve = () => createReservedOrder(f.id, normalizeOrderInput({
    idempotencyKey: randomUUID(), items: [{ productId: f.productId, quantity: 2 }],
    shippingAddress: {
      recipientName: "QA User", phone: "+971501234567", countryCode: "AE", emirate: "Dubai", addressLine1: "QA building 123",
    },
  }));
  const orders = () => prisma.order.findMany({ where: { userId: f.id }, include: { paymentAttempt: true } });
  const stock = async () => (await prisma.productVariant.findMany({
    where: { productId: f.productId }, orderBy: { size: "asc" },
  })).map(row => row.stock);
  const released = { status: "CANCELLED", reservationStatus: "RELEASED", paymentAttempt: null };

  describe.each(["주문 만들기", "결제 시작", "회원 취소"])("%s", name => {
    async function operation(): Promise<Task<unknown>> {
      if (name === "주문 만들기") return reserve;
      const { id } = await reserve();
      expect(await stock()).toEqual([3, 5]);
      return name === "결제 시작" ? () => beginPaymentAttempt(f.id, id, "test") : () => cancelReservedOrder(f.id, id);
    }

    it("먼저 확정한 결제는 탈퇴를 막고 미결제 주문은 재고를 한 번만 돌려준다", async () => {
      const [saved, withdrawn] = await overlap(await operation(), f.withdraw);
      if (name === "결제 시작") {
        expect(saved).toMatchObject({ status: "CREATED" });
        expect(withdrawn).toEqual({ ok: false, error: "ORDER_IN_PROGRESS" });
        expect(await orders()).toMatchObject([{ status: "PENDING", reservationStatus: "ACTIVE", paymentAttempt: saved }]);
        expect(await stock()).toEqual([3, 5]);
        expect(await prisma.userConsent.count({ where: { userId: f.id } })).toBe(0);
        expect(await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ email: f.email });
      } else {
        expect(saved).toMatchObject({ status: name === "회원 취소" ? "CANCELLED" : "PENDING" });
        expect(withdrawn.ok).toBe(true);
        await assertWithdrawn();
        expect(await orders()).toMatchObject([{ ...released, reservationReleaseReason: "CANCELLED" }]);
        expect(await stock()).toEqual([5, 5]);
      }
    });

    it("먼저 탈퇴하면 뒤의 주문 작업은 401이고 새 주문·결제나 중복 반환이 없다", async () => {
      const write = await operation();
      const [withdrawn, error] = await overlap(f.withdraw, () => write().catch((e: unknown) => e));
      expect(withdrawn.ok).toBe(true);
      expect(error).toMatchObject({ status: 401, code: "MEMBER_GONE" });
      await assertWithdrawn();
      expect(await orders()).toMatchObject(name === "주문 만들기" ? [] : [released]);
      expect(await stock()).toEqual([5, 5]);
    });
  });

  it.each(["탈퇴", "만료"])("%s 먼저 잠가도 두 주문의 반대 순서 옵션 재고가 한 번씩만 돌아온다", async first => {
    const variants = await prisma.productVariant.findMany({ where: { productId: f.productId }, orderBy: { id: "asc" } });
    // 만료 함수는 전체 주문을 훑으므로 다른 주문이 포함되는 시각이면 실행하지 않는다.
    const cutoff = new Date("2000-01-01T00:00:00Z");
    await prisma.$transaction(async tx => {
      for (const lines of [variants, [...variants].reverse()]) {
        await tx.order.create({ data: {
          userId: f.id, status: "PENDING", reservationStatus: "ACTIVE", reservationExpiresAt: cutoff,
          subtotal: 200, shipping: 0, total: 200,
          items: lines.map(({ productId, size }) => ({ productId, size, quantity: 1 })),
          reservations: { create: lines.map(({ id }) => ({ variantId: id, quantity: 1 })) },
        } });
      }
      await tx.productVariant.updateMany({ where: { productId: f.productId }, data: { stock: { decrement: 2 } } });
    });
    expect(await stock()).toEqual([3, 3]);
    const eligible = await prisma.order.findMany({
      where: { status: "PENDING", reservationStatus: "ACTIVE", reservationExpiresAt: { lte: cutoff } },
      select: { userId: true },
    });
    expect(eligible).toEqual([{ userId: f.id }, { userId: f.id }]);
    const expire = () => expireOrderReservations(cutoff);
    if (first === "탈퇴") {
      const [withdrawn, expired] = await overlap(f.withdraw, expire, "주문");
      expect(withdrawn.ok).toBe(true);
      expect(expired).toMatchObject({ processed: 2, released: 0 });
    } else {
      const [expired, withdrawn] = await overlap(expire, f.withdraw, "만료");
      expect(expired.processed).toBe(2);
      expect(expired.released).toBeGreaterThanOrEqual(1);
      expect(withdrawn.ok).toBe(true);
    }
    await assertWithdrawn();
    const expired = { ...released, reservationReleaseReason: "EXPIRED" };
    expect(await orders()).toMatchObject([expired, expired]);
    expect(await stock()).toEqual([5, 5]);
  }, 15000);
});
