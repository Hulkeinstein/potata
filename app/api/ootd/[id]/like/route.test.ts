import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), postFindUnique: vi.fn(), likeFindUnique: vi.fn(), likeCreate: vi.fn(),
  likeDelete: vi.fn(), likeDeleteMany: vi.fn(), likeCount: vi.fn(), notificationCreate: vi.fn(), transaction: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
const profileGate = vi.hoisted(() => ({ status: vi.fn() }));
vi.mock("@/lib/onboarding-gate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/onboarding-gate")>()),
  getProfileStatus: profileGate.status,
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  oOTDPost: { findUnique: mocks.postFindUnique },
  oOTDLike: { findUnique: mocks.likeFindUnique, count: mocks.likeCount, deleteMany: mocks.likeDeleteMany },
  $transaction: mocks.transaction,
} }));

import type { NextRequest } from "next/server";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { POST } from "./route";

const request = new Request("http://localhost/api/ootd/p1/like", { method: "POST" }) as NextRequest;
const context = { params: Promise.resolve({ id: "p1" }) };
const tx = {
  $queryRaw: async ({ values }: { values: string[] }) => values.map((id) => ({ id })),
  userConsent: { findMany: async () => [] },
  oOTDPost: { findUnique: mocks.postFindUnique },
  oOTDLike: { findUnique: mocks.likeFindUnique, create: mocks.likeCreate, delete: mocks.likeDelete, deleteMany: mocks.likeDeleteMany, count: mocks.likeCount },
  notification: { create: mocks.notificationCreate },
};

beforeEach(() => {
  resetRateLimitsForTests();
  mocks.transaction.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
});

describe("POST /api/ootd/[id]/like", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    profileGate.status.mockResolvedValue({ kind: "complete" });
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await POST(request, context)).status).toBe(401);
    expect(mocks.postFindUnique).not.toHaveBeenCalled();
  });

  it("returns 404 when the post is absent", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "u1" } });
    mocks.postFindUnique.mockResolvedValue(null);
    expect((await POST(request, context)).status).toBe(404);
  });

  it("creates a like and source-linked notification in one transaction", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "actor" } });
    mocks.postFindUnique.mockResolvedValue({ id: "p1", userId: "owner" });
    mocks.likeFindUnique.mockResolvedValue(null);
    mocks.likeCreate.mockResolvedValue({ id: "l1" });
    mocks.likeCount.mockResolvedValue(1);
    const response = await POST(request, context);
    expect(mocks.notificationCreate).toHaveBeenCalledWith({ data: { recipientId: "owner", actorId: "actor", postId: "p1", type: "LIKE", sourceLikeId: "l1" } });
    expect(await response.json()).toMatchObject({ data: { liked: true, likeCount: 1 } });
  });

  it("does not notify for a self-like", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "owner" } });
    mocks.postFindUnique.mockResolvedValue({ id: "p1", userId: "owner" });
    mocks.likeFindUnique.mockResolvedValue(null);
    mocks.likeCreate.mockResolvedValue({ id: "l1" });
    mocks.likeCount.mockResolvedValue(1);
    await POST(request, context);
    expect(mocks.notificationCreate).not.toHaveBeenCalled();
  });

  it("deletes an existing like and relies on source cascade cleanup", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "actor" } });
    mocks.postFindUnique.mockResolvedValue({ id: "p1", userId: "owner" });
    mocks.likeFindUnique.mockResolvedValue({ id: "l1" });
    mocks.likeDelete.mockResolvedValue({ id: "l1" });
    mocks.likeCount.mockResolvedValue(0);
    const response = await POST(request, context);
    expect(mocks.likeDelete).toHaveBeenCalledWith({ where: { id: "l1" } });
    expect(await response.json()).toMatchObject({ data: { liked: false, likeCount: 0 } });
  });

  it("recovers P2002 by reading the concurrent committed like", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "actor" } });
    mocks.postFindUnique.mockResolvedValue({ id: "p1", userId: "owner" });
    mocks.likeFindUnique.mockResolvedValueOnce({ id: "race-like" });
    mocks.likeCount.mockResolvedValue(1);
    mocks.transaction
      .mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }))
      .mockImplementationOnce(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    const response = await POST(request, context);
    expect(await response.json()).toMatchObject({ data: { liked: true, likeCount: 1 } });
    expect(mocks.notificationCreate).not.toHaveBeenCalled();
  });

  it("returns a sanitized 500 on database failure", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "actor" } });
    mocks.postFindUnique.mockRejectedValue(new Error("secret database detail"));
    const response = await POST(request, context);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "서버 오류가 발생했습니다." });
  });
});

describe("POST /api/ootd/[id]/like — 프로필을 마치지 않은 회원", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "member" } });
    mocks.likeFindUnique.mockResolvedValue({ id: "l1" });
    mocks.postFindUnique.mockResolvedValue({ id: "p1", userId: "owner" });
    profileGate.status.mockResolvedValue({ kind: "incomplete", canComplete: false });
  });

  it.each(["조회 전", "잠금 중"])("글이 %s 사라져도 프로필 미완료 응답을 유지한다", async (when) => {
    if (when === "잠금 중") mocks.postFindUnique.mockResolvedValueOnce({ userId: "owner" });
    mocks.postFindUnique.mockResolvedValueOnce(null);
    const response = await POST(request, context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ONBOARDING_REQUIRED", canComplete: false });
    expect(mocks.likeDeleteMany).not.toHaveBeenCalled();
    expect(mocks.likeCreate).not.toHaveBeenCalled();
    expect(mocks.notificationCreate).not.toHaveBeenCalled();
  });

  it("이미 누른 좋아요는 취소할 수 있다", async () => {
    mocks.likeDeleteMany.mockResolvedValue({ count: 1 });
    mocks.likeCount.mockResolvedValue(4);
    const response = await POST(request, context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { postId: "p1", liked: false, likeCount: 4 } });
    expect(mocks.likeDeleteMany).toHaveBeenCalledWith({ where: { userId: "member", postId: "p1" } });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
  });

  it("취소할 좋아요가 없으면 잠금 전에 거절한다", async () => {
    mocks.likeFindUnique.mockResolvedValueOnce(null);
    const response = await POST(request, context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ONBOARDING_REQUIRED", canComplete: false });
    expect(mocks.likeFindUnique).toHaveBeenCalledWith({ where: { userId_postId: { userId: "member", postId: "p1" } }, select: { id: true } });
    expect(mocks.postFindUnique).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.likeDeleteMany).not.toHaveBeenCalled();
  });

  it("잠금 중 좋아요가 사라져도 새로 누를 수 없고 행과 알림을 만들지 않는다", async () => {
    mocks.likeDeleteMany.mockResolvedValue({ count: 0 });
    const response = await POST(request, context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ONBOARDING_REQUIRED", canComplete: false });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.likeCreate).not.toHaveBeenCalled();
    expect(mocks.notificationCreate).not.toHaveBeenCalled();
  });

  it("없는 계정은 401이고 아무것도 지우지 않는다", async () => {
    profileGate.status.mockResolvedValue({ kind: "missing" });
    expect((await POST(request, context)).status).toBe(401);
    expect(mocks.likeDeleteMany).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
