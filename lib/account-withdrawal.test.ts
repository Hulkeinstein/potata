// @vitest-environment node
import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withdrawAccount } from "./account-withdrawal";
import { createLockedPassword, hasPassword } from "./password";
import { sessionStamp } from "./session-stamp";
import type { WithdrawalRequest } from "./withdrawal-confirmation";
import * as policy from "./withdrawal-policy";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(), member: vi.fn(), withdrawn: vi.fn(), admin: vi.fn(),
  consume: vi.fn(), settle: vi.fn(), tag: vi.fn(), path: vi.fn(), log: vi.fn(), clean: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
    user: { findUnique: mocks.member },
    userConsent: { findFirst: mocks.withdrawn },
  },
}));
vi.mock("@/lib/admin", () => ({ isAdmin: mocks.admin }));
vi.mock("@/lib/rate-limit", () => ({ consumeSharedRateLimit: mocks.consume, DAY_MS: 86400000 }));
vi.mock("@/lib/withdrawal-orders", () => ({ settleOrdersForWithdrawal: mocks.settle }));
vi.mock("@/lib/withdrawal-photos", () => ({ cleanWithdrawnPhotos: mocks.clean }));
vi.mock("next/cache", () => ({ revalidateTag: mocks.tag, revalidatePath: mocks.path }));
vi.mock("@/lib/server-log", () => ({ logServerError: mocks.log }));

const userId = "member";
const member = { email: "A_%@Example.test", passwordHash: null };
let request: WithdrawalRequest;
const success = { ok: true, value: { userId, cleanupPending: false } };
const apply = vi.spyOn(policy, "applyWithdrawal");
const commit = vi.fn();
const rollback = vi.fn();
const deletable = () => ({ deleteMany: vi.fn() });
const tx = {
  $queryRaw: vi.fn(), $executeRaw: vi.fn(),
  user: { findUnique: vi.fn(), update: vi.fn() },
  userConsent: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  legalDocumentVersion: { upsert: vi.fn() },
  userSettings: deletable(), wishlistItem: deletable(), cartItem: deletable(), recentTryOn: deletable(),
  adminStepUpProof: deletable(), notification: deletable(), follow: deletable(),
  oOTDPost: deletable(), oOTDComment: deletable(), oOTDLike: deletable(),
  question: { ...deletable(), findMany: vi.fn() },
  review: { ...deletable(), findMany: vi.fn(), aggregate: vi.fn() },
  product: { update: vi.fn() },
};

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "account-withdrawal-test-only");
  request = {
    userId, shownEmail: member.email, signInId: "session", sessionStamp: sessionStamp(userId, member.passwordHash),
    confirmation: { method: "google" }, googleAuthTime: Math.floor(Date.now() / 1000),
  };
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async (operation) => {
    try {
      const value = await operation(tx);
      commit();
      return value;
    } catch (error) {
      rollback();
      throw error;
    }
  });
  mocks.member.mockResolvedValue(member);
  mocks.withdrawn.mockResolvedValue(null);
  mocks.consume.mockResolvedValue({ allowed: true });
  mocks.settle.mockResolvedValue({ ok: true });
  mocks.clean.mockResolvedValue({ ok: true });
  tx.$queryRaw.mockResolvedValue([{ id: userId }]);
  tx.user.findUnique.mockResolvedValue(member);
  tx.userConsent.findMany.mockResolvedValue([]);
  tx.userConsent.findFirst.mockResolvedValue({ documentVersionId: "prior" });
  tx.legalDocumentVersion.upsert.mockResolvedValue({ id: "current" });
  tx.review.findMany.mockResolvedValue([{ productId: "b" }, { productId: "a" }]);
  tx.review.aggregate.mockResolvedValue({ _avg: { rating: 3 }, _count: { _all: 1 } });
  tx.question.findMany.mockResolvedValue([{ productId: "b" }, { productId: "c" }, { productId: "c" }]);
});

afterEach(() => vi.unstubAllEnvs());

describe("withdrawAccount", () => {
  it.each([
    ["비밀번호 변경", "old-password", "new-password"],
    ["같은 비밀번호로 모든 기기 로그아웃", "same-password", "same-password"],
    ["Google 확인 후 모든 기기 로그아웃", null, null],
  ] as const)("로그인 확인 뒤 %s 시 본인 확인과 자료 변경을 시작하지 않는다", async (_, previous, current) => {
    const previousHash = previous ? bcrypt.hashSync(previous, 4) : null;
    const passwordHash = current ? bcrypt.hashSync(current, 4) : createLockedPassword();
    mocks.member.mockResolvedValue({ ...member, passwordHash });
    expect(await withdrawAccount({
      ...request,
      sessionStamp: sessionStamp(userId, previousHash),
      confirmation: current ? { method: "password", currentPassword: current } : { method: "google" },
    })).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
    expect(mocks.consume).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.userConsent.create).not.toHaveBeenCalled();
  });

  it("확인·잠금·재확인·주문 정리 뒤에 삭제하고 마지막 약관 동의 버전으로 철회를 확정한다", async () => {
    expect(await withdrawAccount(request)).toEqual(success);
    expect(mocks.consume).toHaveBeenCalledBefore(mocks.transaction);
    expect(mocks.transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { isolationLevel: "ReadCommitted" });
    expect(tx.$queryRaw.mock.calls[0][0].text.trim()).toMatch(/FROM "User".*ORDER BY "id" FOR UPDATE$/);
    expect(tx.$queryRaw).toHaveBeenCalledBefore(tx.userConsent.findMany);
    expect(tx.userConsent.findMany).toHaveBeenCalledBefore(tx.user.findUnique);
    expect(tx.user.findUnique).toHaveBeenCalledBefore(mocks.settle);
    expect(mocks.settle).toHaveBeenCalledBefore(apply);
    const occurredAt = mocks.settle.mock.calls[0][2];
    expect(occurredAt).toBeInstanceOf(Date);
    expect(apply).toHaveBeenCalledExactlyOnceWith(tx, { userId, email: member.email, occurredAt });
    expect(tx.userConsent.findFirst).toHaveBeenCalledWith({
      where: { userId, action: "GRANT", documentVersion: { type: "TERMS" } },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }], select: { documentVersionId: true },
    });
    expect(tx.legalDocumentVersion.upsert).not.toHaveBeenCalled();
    expect(tx.user.update).toHaveBeenCalledBefore(tx.userConsent.create);
    expect(tx.userConsent.create).toHaveBeenCalledExactlyOnceWith({
      data: { userId, documentVersionId: "prior", action: "WITHDRAW", source: "ACCOUNT_WITHDRAWAL", occurredAt },
    });
    expect(tx.userConsent.create).toHaveBeenCalledBefore(commit);
    expect(commit).toHaveBeenCalledBefore(mocks.tag);
    expect(commit).toHaveBeenCalledBefore(mocks.path);
    expect(commit).toHaveBeenCalledBefore(mocks.clean);
    expect(mocks.clean).toHaveBeenCalledExactlyOnceWith(userId);
    expect(mocks.tag).toHaveBeenCalledExactlyOnceWith("products", { expire: 0 });
    expect(mocks.path.mock.calls.map(([path]) => path).sort()).toEqual(["/product/a", "/product/b", "/product/c"]);
  });

  it("본인 자료와 양쪽 관계를 지우고 원래 주소를 패턴 없이 비교하며 로그인 값을 바꾼다", async () => {
    await withdrawAccount(request);
    for (const model of [tx.userSettings, tx.wishlistItem, tx.cartItem, tx.recentTryOn, tx.oOTDPost,
      tx.oOTDComment, tx.oOTDLike, tx.review, tx.question]) {
      expect(model.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { userId } });
    }
    expect(tx.adminStepUpProof.deleteMany).toHaveBeenCalledWith({ where: { actorId: userId } });
    expect(tx.notification.deleteMany).toHaveBeenCalledWith({ where: { OR: [{ recipientId: userId }, { actorId: userId }] } });
    expect(tx.follow.deleteMany).toHaveBeenCalledWith({ where: { OR: [{ followerId: userId }, { followingId: userId }] } });
    expect(tx.$executeRaw.mock.calls.map(([sql, ...values]) => [sql.join("?"), ...values])).toEqual([
      ['DELETE FROM "VerificationCode" WHERE lower("email") = lower(?)', "a_%@example.test"],
      ['UPDATE "CouponIssuanceBatch" SET "targetEmail" = NULL WHERE lower("targetEmail") = lower(?)', "a_%@example.test"],
    ]);
    expect(tx.user.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: userId },
      data: {
        email: expect.stringMatching(/^withdrawn-[a-f0-9-]{36}@account\.invalid$/),
        name: "", passwordHash: expect.stringMatching(/^!.+/), emailVerified: false,
        avatar: null, handle: null, onboardingCompletedAt: null,
      },
    });
    expect(hasPassword(tx.user.update.mock.calls[0][0].data.passwordHash)).toBe(false);
  });

  it("리뷰 삭제 뒤 상품을 순서대로 잠그고 남은 리뷰로 한 번씩 재집계한다", async () => {
    await withdrawAccount(request);
    expect(tx.review.findMany).toHaveBeenCalledBefore(tx.review.deleteMany);
    expect(tx.question.findMany).toHaveBeenCalledBefore(tx.question.deleteMany);
    expect(tx.review.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[1]);
    expect(tx.$queryRaw.mock.calls.slice(1).map(([sql, id]) => [sql.join("?"), id])).toEqual([
      ['SELECT "id" FROM "Product" WHERE "id" = ? FOR NO KEY UPDATE', "a"],
      ['SELECT "id" FROM "Product" WHERE "id" = ? FOR NO KEY UPDATE', "b"],
    ]);
    expect(tx.product.update.mock.calls).toEqual(["a", "b"].map(id => [
      { where: { id }, data: { rating: 3, reviewCount: 1 } },
    ]));
  });

  it("동의가 없으면 가입과 같은 약관을 만들고 복원 시각으로 철회만 기록한다", async () => {
    tx.userConsent.findFirst.mockResolvedValue(null);
    const occurredAt = new Date("2025-12-31T12:00:00Z");
    await apply(tx as unknown as Prisma.TransactionClient, { userId, email: member.email, occurredAt });
    const key = { type: "TERMS", version: "draft-2026-09-01", locale: "en-AE" };
    expect(tx.legalDocumentVersion.upsert).toHaveBeenCalledExactlyOnceWith({
      where: { type_version_locale: key }, update: {},
      create: { ...key, status: "DRAFT", contentHash: "potata-terms-draft-2026-09-01" },
    });
    expect(tx.userConsent.create).toHaveBeenCalledExactlyOnceWith({
      data: { userId, documentVersionId: "current", action: "WITHDRAW", source: "ACCOUNT_WITHDRAWAL", occurredAt },
    });
  });

  it("마지막 쓰기가 실패하면 전체 취소하고 캐시를 건드리지 않는다", async () => {
    const error = new Error("insert failed");
    tx.userConsent.create.mockRejectedValue(error);
    await expect(withdrawAccount(request)).rejects.toBe(error);
    expect(tx.user.update).toHaveBeenCalledBefore(rollback);
    expect(rollback).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
    expect(mocks.tag).not.toHaveBeenCalled();
    expect(mocks.path).not.toHaveBeenCalled();
    expect(mocks.clean).not.toHaveBeenCalled();
  });

  it("확정 뒤 사진 정리가 실패해도 탈퇴는 성공하고 미정리로 알린다", async () => {
    mocks.clean.mockResolvedValue({ ok: false });
    expect(await withdrawAccount(request)).toEqual({ ok: true, value: { userId, cleanupPending: true } });
    expect(commit).toHaveBeenCalledBefore(mocks.clean);
    expect(rollback).not.toHaveBeenCalled();
  });

  it.each(["ORDER_IN_PROGRESS", "ACCOUNT_CHANGED"])("%s 거절은 확정하지 않는다", async (error) => {
    if (error === "ORDER_IN_PROGRESS") mocks.settle.mockResolvedValue({ ok: false, reason: error });
    else tx.user.findUnique.mockResolvedValue({ ...member, passwordHash: "changed" });
    expect(await withdrawAccount(request)).toEqual({ ok: false, error });
    expect(mocks.settle).toHaveBeenCalledTimes(error === "ORDER_IN_PROGRESS" ? 1 : 0);
    expect(apply).not.toHaveBeenCalled();
    expect(rollback).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
    expect(mocks.tag).not.toHaveBeenCalled();
  });

  it("이메일 변경과 이미 끝난 탈퇴는 탈퇴 기록으로 구분한다", async () => {
    expect(await withdrawAccount(request)).toEqual(success);
    mocks.member.mockResolvedValue(tx.user.update.mock.calls[0][0].data);
    mocks.withdrawn.mockResolvedValue({ id: "event" });
    expect(await withdrawAccount(request)).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
    expect(mocks.withdrawn).toHaveBeenCalledWith({
      where: { userId, source: "ACCOUNT_WITHDRAWAL" }, select: { id: true },
    });
    mocks.member.mockResolvedValue({ ...member, email: "changed@example.test" });
    expect(await withdrawAccount(request)).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
    mocks.withdrawn.mockResolvedValue(null);
    expect(await withdrawAccount(request)).toEqual({ ok: false, error: "ACCOUNT_CHANGED" });
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(tx.userConsent.create).toHaveBeenCalledOnce();
  });

  it("잠금 대기 중 탈퇴가 확정되면 로그인이 끝난 것으로 처리한다", async () => {
    tx.userConsent.findMany.mockResolvedValue([{ userId }]);
    expect(await withdrawAccount(request)).toEqual({ ok: false, error: "NOT_SIGNED_IN" });
    expect(mocks.settle).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it("충돌 시 잠금부터 다시 시작하고 두 한도는 각각 한 번만 차감한다", async () => {
    tx.userConsent.create.mockRejectedValueOnce({ code: "P2034" });
    expect(await withdrawAccount(request)).toEqual(success);
    expect(mocks.consume.mock.calls.map(([key]) => key)).toEqual([
      "account-confirm:member:session", "account-confirm-daily:member:session",
    ]);
    expect(tx.userConsent.findMany).toHaveBeenCalledTimes(2);
    expect(tx.user.findUnique).toHaveBeenCalledTimes(2);
    expect(mocks.settle).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenCalledOnce();
    expect(mocks.tag).toHaveBeenCalledOnce();
  });

  it("충돌 네 번이면 재시도 오류를 그대로 올린다", async () => {
    tx.userConsent.create.mockRejectedValue({ code: "P2034" });
    await expect(withdrawAccount(request)).rejects.toMatchObject({ status: 409, code: "WRITE_RETRY" });
    expect(rollback).toHaveBeenCalledTimes(4);
    expect(mocks.tag).not.toHaveBeenCalled();
  });

  it("캐시 하나가 실패해도 나머지를 비우고 탈퇴 성공을 유지한다", async () => {
    const error = new Error("cache failed");
    mocks.tag.mockImplementationOnce(() => { throw error; });
    mocks.path.mockImplementationOnce(() => { throw error; });
    expect(await withdrawAccount(request)).toEqual(success);
    expect(mocks.path).toHaveBeenCalledTimes(3);
    expect(mocks.log.mock.calls).toEqual(Array(2).fill(["[account-withdrawal] cache", error]));
    expect(commit).toHaveBeenCalledOnce();
  });
});
