// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as removeAvatar, POST as uploadAvatar } from "@/app/api/users/me/avatar/route";
import { PATCH as onboarding } from "@/app/api/users/me/onboarding/route";
import { PATCH as handle } from "@/app/api/users/me/handle/route";
import { PATCH as settings } from "@/app/api/users/me/settings/route";
import { PUT as cart } from "@/app/api/cart/route";
import { POST as wishlist } from "@/app/api/wishlist/route";
import { POST as recent } from "@/app/api/recents/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as verify } from "@/app/api/auth/verify/route";
import { revokeSessions } from "./account-security";
import { grantPoints, issueCoupon, previewAudience } from "./benefits/admin-service";
import { LEGAL_VERSION } from "./onboarding";

const { tx, db, upload, remove, send, log } = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    userConsent: { findMany: vi.fn(), createMany: vi.fn() },
    user: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), createMany: vi.fn() },
    legalDocumentVersion: { upsert: vi.fn() },
    userSettings: { upsert: vi.fn() },
    product: { findUnique: vi.fn(), findMany: vi.fn() },
    cartItem: { deleteMany: vi.fn(), createMany: vi.fn() },
    wishlistItem: { findUnique: vi.fn(), createMany: vi.fn(), delete: vi.fn() },
    recentTryOn: { upsert: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
    verificationCode: { findFirst: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
    pointLedgerEntry: { findUnique: vi.fn(), create: vi.fn() },
    couponIssuanceBatch: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    couponCampaign: { findUnique: vi.fn() },
    userCouponGrant: { createMany: vi.fn() },
  };
  const db = {
    product: { findUnique: vi.fn() },
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    verificationCode: { findFirst: vi.fn(), updateMany: vi.fn() },
    couponIssuanceBatch: { findUnique: vi.fn() },
    $transaction: vi.fn((run: (client: typeof tx) => Promise<unknown>) => run(tx)),
  };
  return { tx, db, upload: vi.fn(), remove: vi.fn(), send: vi.fn(), log: vi.fn() };
});

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/prelaunch-access", () => ({ canCompleteOnboarding: () => true }));
vi.mock("@/lib/products", () => ({ getProductById: vi.fn() }));
vi.mock("@/lib/server-log", () => ({ logServerError: log, logServerWarn: log }));
vi.mock("@/lib/rate-limit", () => ({ clientIp: () => "local", consumeRateLimit: async () => true }));
vi.mock("@/lib/supabase-storage", () => ({ uploadProfileImage: upload, removeProfileImagesByUrl: remove }));
vi.mock("@/lib/image-normalize", () => ({ normalizeImage: async (data: ArrayBuffer) => ({ ok: true, value: { data } }) }));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: send }));
vi.mock("bcryptjs", () => ({ default: { hash: async () => "hashed" } }));
vi.mock("@/lib/signup-pending", () => ({
  createSignupPendingToken: () => "token", readSignupPendingId: () => "pending",
  SIGNUP_PENDING_COOKIE: "test", SIGNUP_PENDING_TTL_MS: 3600000, signupPendingCookieOptions: () => ({}),
}));

const email = "owner@example.test";
const member = { id: "u1", email, emailVerified: false, handle: null, avatar: "old", passwordHash: null, onboardingCompletedAt: new Date() };
const pending = { id: "pending", email, code: "12345678", name: "Owner", passwordHash: "hashed", attempts: 0, createdAt: new Date(), expiresAt: new Date(Date.now() + 600000) };
const request = (body: object, method = "POST") => new NextRequest("http://localhost", {
  method, body: JSON.stringify(body), headers: { "content-type": "application/json" },
});
const photo = () => {
  const body = new FormData();
  body.set("image", new File([new Uint8Array([255, 216, 255, 255, 217])], "a.jpg", { type: "image/jpeg" }));
  return uploadAvatar(new Request("http://localhost", { method: "POST", body }));
};
const profile = { name: "Owner", handle: "owner_123", termsVersion: LEGAL_VERSION, privacyVersion: LEGAL_VERSION, termsAccepted: true, privacyAccepted: true, marketingAccepted: false };
const withdraw = () => tx.userConsent.findMany.mockResolvedValue([{ userId: "u1" }]);

beforeEach(() => {
  vi.clearAllMocks();
  db.user.findUnique.mockResolvedValue(member);
  db.product.findUnique.mockResolvedValue({ id: "p" });
  tx.$queryRaw.mockResolvedValue([{ id: member.id }]);
  tx.userConsent.findMany.mockResolvedValue([]);
  tx.user.findUnique.mockReset().mockImplementation(async ({ where }) => where.handle ? null : member);
  tx.user.findUniqueOrThrow.mockResolvedValue(member);
  tx.user.updateMany.mockResolvedValue({ count: 1 });
  tx.user.update.mockResolvedValue({ handle: profile.handle });
  tx.legalDocumentVersion.upsert.mockImplementation(async ({ create }) => ({ ...create, id: create.type }));
  tx.product.findUnique.mockResolvedValue({ id: "p" });
  tx.product.findMany.mockResolvedValue([{ id: "p" }]);
  tx.recentTryOn.findMany.mockResolvedValue([]);
  db.verificationCode.findFirst.mockResolvedValue(pending);
  tx.verificationCode.findFirst.mockResolvedValue(pending);
  tx.verificationCode.create.mockResolvedValue(pending);
  db.verificationCode.updateMany.mockResolvedValue({ count: 1 });
  upload.mockResolvedValue({ publicUrl: "new" });
  send.mockResolvedValue({ success: true });
  db.user.findMany.mockResolvedValue([{ id: "u1" }]);
  tx.user.findMany.mockResolvedValue([{ id: "u1" }]);
  tx.couponCampaign.findUnique.mockResolvedValue({ active: true });
  tx.couponIssuanceBatch.create.mockResolvedValue({ id: "batch" });
  tx.userCouponGrant.createMany.mockResolvedValue({ count: 1 });
});

const routes = [
  { name: "avatar POST", call: photo, save: tx.user.updateMany },
  { name: "avatar DELETE", call: removeAvatar, save: tx.user.updateMany },
  { name: "onboarding", call: () => {
    tx.user.findUnique.mockResolvedValueOnce({ ...member, onboardingCompletedAt: null });
    return onboarding(request(profile, "PATCH"));
  }, save: tx.user.update },
  { name: "handle", call: () => handle(request({ handle: profile.handle }, "PATCH")), save: tx.user.update },
  { name: "settings", call: () => settings(request({ preferredSize: "M" }, "PATCH")), save: tx.userSettings.upsert },
  { name: "cart", call: () => cart(request({ items: [{ productId: "p", quantity: 1 }] }, "PUT")), save: tx.cartItem.createMany },
  { name: "wishlist", call: () => wishlist(request({ productId: "p" })), save: tx.wishlistItem.createMany },
  { name: "recents", call: () => recent(request({ productId: "p" })), save: tx.recentTryOn.upsert },
  { name: "signup", call: () => signup(request({ email, password: "password1" })), save: tx.verificationCode.create },
  { name: "verify", call: () => verify(request({ email, code: pending.code })), save: tx.user.updateMany },
];

describe.each(routes)("$name", ({ name, call, save }) => {
  it("탈퇴한 회원이면 저장하지 않는다", async () => {
    withdraw();
    const response = await call();
    if (name === "signup") {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ success: false, error: "다시 회원가입을 시도해주세요." });
    } else if (name === "verify") {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ success: false, error: "인증 요청을 찾을 수 없습니다. 다시 회원가입을 시도해주세요." });
    } else {
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: "MEMBER_GONE" });
    }
    expect(save).not.toHaveBeenCalled();
    expect(tx.cartItem.deleteMany).not.toHaveBeenCalled();
    expect(tx.userConsent.createMany).not.toHaveBeenCalled();
    expect(tx.verificationCode.updateMany).not.toHaveBeenCalled();
    expect(tx.verificationCode.deleteMany).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    if (name === "avatar POST") {
      expect(upload).toHaveBeenCalledBefore(tx.$queryRaw);
      expect(remove).toHaveBeenCalledExactlyOnceWith("u1", ["new"]);
    } else expect(remove).not.toHaveBeenCalled();
  });

  it("잠금과 탈퇴 확인 뒤 한 번 저장한다", async () => {
    expect((await call()).status).toBe(200);
    expect(tx.$queryRaw).toHaveBeenCalledBefore(tx.userConsent.findMany);
    expect(tx.userConsent.findMany).toHaveBeenCalledBefore(save);
    expect(save).toHaveBeenCalledTimes(1);
    if (name === "avatar POST") expect(remove).toHaveBeenCalledExactlyOnceWith("u1", ["old"]);
  });
});

it("새 사진 정리에 실패해도 탈퇴 응답을 유지하고 상수로 기록한다", async () => {
  withdraw();
  remove.mockRejectedValueOnce(new Error("cleanup"));
  expect((await photo()).status).toBe(401);
  expect(log).toHaveBeenCalledExactlyOnceWith("[me/avatar] image cleanup failed", expect.any(Error), { stage: "compensation" });
});

it("잠금 사이에 시도 횟수만 올랐다면 맞는 코드로 인증한다", async () => {
  tx.verificationCode.findFirst.mockResolvedValueOnce({ ...pending, attempts: 2 });
  expect((await verify(request({ email, code: pending.code }))).status).toBe(200);
  expect(db.verificationCode.updateMany).toHaveBeenCalledBefore(tx.$queryRaw);
  expect(tx.userConsent.findMany).toHaveBeenCalledBefore(tx.verificationCode.findFirst);
  expect(tx.verificationCode.findFirst).toHaveBeenCalledBefore(tx.user.updateMany);
  expect(tx.user.updateMany).toHaveBeenCalledTimes(1);
});

it.each([{ code: "87654321" }, { passwordHash: "changed" }])("잠금 사이에 대기 기록이 바뀌면 인증을 확정하지 않는다 (%#)", async (change) => {
  tx.verificationCode.findFirst.mockResolvedValueOnce({ ...pending, ...change });
  expect((await verify(request({ email, code: pending.code }))).status).toBe(404);
  expect(tx.user.updateMany).not.toHaveBeenCalled();
  expect(tx.verificationCode.deleteMany).not.toHaveBeenCalled();
});

it.each([handle, settings])("잠금 뒤 프로필이 미완료면 저장을 거부한다 (%#)", async (route) => {
  tx.user.findUnique.mockResolvedValueOnce({ ...member, onboardingCompletedAt: null });
  const body = route === handle ? { handle: profile.handle } : { preferredSize: "M" };
  expect((await route(request(body, "PATCH"))).status).toBe(403);
  expect(tx.user.update).not.toHaveBeenCalled();
  expect(tx.userSettings.upsert).not.toHaveBeenCalled();
});

it("동시 가입으로 생긴 계정도 먼저 잠근다", async () => {
  db.user.findUnique.mockResolvedValueOnce(null);
  tx.user.createMany.mockResolvedValueOnce({ count: 0 });
  expect((await signup(request({ email, password: "password1" }))).status).toBe(200);
  expect(tx.user.createMany).toHaveBeenCalledBefore(tx.$queryRaw);
  expect(tx.userConsent.findMany).toHaveBeenCalledBefore(tx.verificationCode.create);
  expect(send).toHaveBeenCalledTimes(1);
});

it("세션 종료용 비밀번호도 탈퇴 후에는 바꾸지 않는다", async () => {
  const revoke = () => revokeSessions({ userId: member.id, shownEmail: email, signInId: "login", googleAuthTime: undefined, confirmation: { method: "google" } });
  withdraw();
  expect(await revoke()).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
  expect(tx.user.updateMany).not.toHaveBeenCalled();
  tx.userConsent.findMany.mockResolvedValue([]);
  expect(await revoke()).toEqual({ ok: true, value: null });
  expect(tx.user.updateMany).toHaveBeenCalledTimes(1);
});

const mutation = { reason: "test", idempotencyKey: "key" };
const points = () => grantPoints("admin", { ...mutation, email, amount: 10 });

it("포인트는 잠근 수신자에게만 지급한다", async () => {
  withdraw();
  await expect(points()).rejects.toMatchObject({ code: "TARGET_GONE", status: 404 });
  expect(tx.pointLedgerEntry.create).not.toHaveBeenCalled();
  tx.userConsent.findMany.mockResolvedValue([]);
  tx.user.findUnique.mockResolvedValueOnce({ id: "new-member" });
  await expect(points()).rejects.toThrow("사용자를 찾을 수 없습니다.");
  expect(tx.pointLedgerEntry.create).not.toHaveBeenCalled();
  await points();
  expect(tx.pointLedgerEntry.create).toHaveBeenCalledTimes(1);
});

it.each(["INDIVIDUAL", "ALL_VERIFIED_USERS"] as const)("쿠폰 %s 발급은 미리보기와 같은 대상만 허용한다", async (audience) => {
  const { count, token } = await previewAudience("campaign", audience, email);
  const issue = () => issueCoupon("admin", { ...mutation, campaignId: "campaign", audience, email, confirmedCount: count, confirmedToken: token });
  withdraw();
  await expect(issue()).rejects.toThrow("다시 미리보기");
  tx.userConsent.findMany.mockResolvedValue([]);
  tx.user.findMany.mockResolvedValueOnce([{ id: "new-member" }]);
  await expect(issue()).rejects.toThrow("다시 미리보기");
  expect(tx.couponIssuanceBatch.create).not.toHaveBeenCalled();
  expect(tx.userCouponGrant.createMany).not.toHaveBeenCalled();
  tx.$queryRaw.mockRejectedValueOnce({ code: "P2010", meta: { driverAdapterError: { cause: { originalCode: "40001" } } } });
  await issue();
  expect(tx.userCouponGrant.createMany).toHaveBeenCalledTimes(1);
  expect(db.$transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
});
