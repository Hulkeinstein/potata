import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), sharedLimit: vi.fn(), postFind: vi.fn(), postUpdate: vi.fn(), commentCreate: vi.fn(),
  questionFind: vi.fn(), questionCreate: vi.fn(), questionUpdate: vi.fn(), questionDelete: vi.fn(), productFind: vi.fn(),
  userFind: vi.fn(), likeFind: vi.fn(), likeCreate: vi.fn(), likeDelete: vi.fn(), likeDeleteMany: vi.fn(),
  followFind: vi.fn(), followCreate: vi.fn(), followDelete: vi.fn(), notify: vi.fn(), profile: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/onboarding-gate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/onboarding-gate")>()),
  requireCompletedProfile: vi.fn(async () => null),
  getProfileStatus: mocks.profile,
}));
vi.mock("@/lib/admin", () => ({ isAdmin: (email?: string) => email === "admin@example.com" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ removeOOTDImagesByUrl: vi.fn() }));
vi.mock("@/lib/prisma", () => {
  const client = {
    $queryRaw: async ({ values }: { values: string[] }) => values.map(id => ({ id })),
    userConsent: { findMany: async () => [] },
    oOTDPost: { findUnique: mocks.postFind, update: mocks.postUpdate },
    oOTDComment: { create: mocks.commentCreate },
    question: { findUnique: mocks.questionFind, create: mocks.questionCreate, update: mocks.questionUpdate, delete: mocks.questionDelete },
    product: { findUnique: mocks.productFind },
    user: { findUnique: mocks.userFind },
    oOTDLike: { findUnique: mocks.likeFind, create: mocks.likeCreate, delete: mocks.likeDelete, deleteMany: mocks.likeDeleteMany, count: vi.fn(async () => 0) },
    follow: { findUnique: mocks.followFind, createMany: mocks.followCreate, deleteMany: mocks.followDelete, count: vi.fn(async () => 0) },
    notification: { create: mocks.notify },
  };
  return { prisma: { ...client, $transaction: (run: (tx: typeof client) => unknown) => run(client) } };
});
vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rate-limit")>();
  mocks.sharedLimit.mockImplementation(actual.consumeSharedRateLimit);
  return { ...actual, consumeSharedRateLimit: mocks.sharedLimit };
});

import { POST as postComment } from "@/app/api/ootd/[id]/comments/route";
import { POST as toggleLike } from "@/app/api/ootd/[id]/like/route";
import { PATCH as editPost } from "@/app/api/ootd/[id]/route";
import { DELETE as deleteQuestion, PATCH as editQuestion } from "@/app/api/products/[id]/questions/[questionId]/route";
import { POST as postQuestion } from "@/app/api/products/[id]/questions/route";
import { POST as toggleFollow } from "@/app/api/users/[id]/follow/route";
import { resetRateLimitsForTests } from "@/lib/rate-limit";

const MINUTE = 60_000;
const request = (body: unknown = {}) =>
  new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as NextRequest;
const at = <T extends object>(params: T) => ({ params: Promise.resolve(params) });

const comment = (post = "p1", content = "좋아요") => postComment(request({ content }), at({ id: post }));
const ask = (content = "재입고되나요?") => postQuestion(request({ content }), at({ id: "g1" }));
const like = (post = "p1") => toggleLike(request(), at({ id: post }));
const follow = (user = "t1") => toggleFollow(request(), at({ id: user }));

async function times(count: number, run: (index: number) => Promise<Response>, status: number) {
  for (let i = 0; i < count; i++) expect((await run(i)).status).toBe(status);
}
async function expectLimited(response: Response, code: string) {
  expect(response.status).toBe(429);
  expect(await response.json()).toMatchObject({ success: false, code });
}
const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
const signIn = (id: string, email = "member@example.com") => mocks.auth.mockResolvedValue({ user: { id, email } });

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimitsForTests();
  // 하루가 막 시작한 시각에 고정해 날짜가 바뀌는 순간에도 결과가 같게 한다.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T00:00:00Z"));
  signIn("u1");
  mocks.profile.mockResolvedValue({ kind: "complete" });
  mocks.postFind.mockImplementation(async ({ where }: { where: { id: string } }) => ({ id: where.id, userId: "owner" }));
  mocks.commentCreate.mockResolvedValue({ id: "c", postId: "p1", content: "좋아요", createdAt: new Date(), user: { id: "u1", name: "A", handle: "a", avatar: null } });
  mocks.productFind.mockResolvedValue({ id: "g1" });
  mocks.questionCreate.mockResolvedValue({ id: "q" });
  mocks.questionFind.mockResolvedValue({ id: "q1", userId: "u1", productId: "g1" });
  mocks.userFind.mockResolvedValue({ id: "t1" });
  mocks.likeCreate.mockResolvedValue({ id: "l1" });
  mocks.followCreate.mockResolvedValue({ count: 1 });
  mocks.postUpdate.mockResolvedValue({ id: "p1", caption: "수정" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("댓글 한도", () => {
  it("10분에 21번째는 본문을 읽기 전에 막고 저장하지 않는다", async () => {
    await times(20, (i) => comment(`p${i}`), 201);
    const blocked = request({ content: "좋아요" });
    await expectLimited(await postComment(blocked, at({ id: "p99" })), "COMMENT_TOO_FREQUENT");
    expect(blocked.bodyUsed).toBe(false);
    expect(mocks.commentCreate).toHaveBeenCalledTimes(20);
    expect(mocks.notify).toHaveBeenCalledTimes(20);
    signIn("u2");
    expect((await comment()).status).toBe(201);
    signIn("u1");
    advance(10 * MINUTE);
    expect((await comment()).status).toBe(201);
  });

  it("같은 게시물은 한 시간에 10개까지이고 다른 게시물에는 쓸 수 있다", async () => {
    await times(10, () => comment(), 201);
    advance(11 * MINUTE);
    await expectLimited(await comment(), "COMMENT_POST_LIMIT");
    expect((await comment("p2")).status).toBe(201);
    expect(mocks.commentCreate).toHaveBeenCalledTimes(11);
  });

  it("하루 101번째는 막고, 막힌 요청과 잘못된 요청은 하루 횟수를 쓰지 않는다", async () => {
    await times(1, () => comment("p1", " "), 400);
    mocks.postFind.mockResolvedValueOnce(null);
    await times(1, () => comment("gone"), 404);
    expect(mocks.sharedLimit).not.toHaveBeenCalled();
    for (let round = 0; round < 5; round++) {
      advance(11 * MINUTE);
      await times(20, (i) => comment(`r${round}-${i}`), 201);
    }
    advance(11 * MINUTE);
    await expectLimited(await comment("last"), "COMMENT_DAILY_LIMIT");
    expect(mocks.commentCreate).toHaveBeenCalledTimes(100);
    vi.setSystemTime(new Date("2026-06-02T00:00:00Z"));
    expect((await comment("last")).status).toBe(201);
  });

  it("하루 횟수를 셀 수 없으면 500이고 저장하지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.sharedLimit.mockRejectedValueOnce(new Error("db down")).mockRejectedValueOnce(new Error("db down"));
    expect((await comment()).status).toBe(500);
    expect((await ask()).status).toBe(500);
    expect(mocks.commentCreate).not.toHaveBeenCalled();
    expect(mocks.questionCreate).not.toHaveBeenCalled();
  });
});

describe("문의 한도", () => {
  it("10분에 6번째는 막는다", async () => {
    await times(5, () => ask(), 201);
    await expectLimited(await ask(), "QUESTION_TOO_FREQUENT");
    expect(mocks.questionCreate).toHaveBeenCalledTimes(5);
  });

  it("하루 21번째는 막고, 잘못된 요청은 하루 횟수를 쓰지 않는다", async () => {
    await times(1, () => ask(" "), 400);
    mocks.productFind.mockResolvedValueOnce(null);
    await times(1, () => ask(), 400);
    expect(mocks.sharedLimit).not.toHaveBeenCalled();
    for (let round = 0; round < 4; round++) {
      advance(11 * MINUTE);
      await times(5, () => ask(), 201);
    }
    advance(11 * MINUTE);
    await expectLimited(await ask(), "QUESTION_DAILY_LIMIT");
    expect(mocks.questionCreate).toHaveBeenCalledTimes(20);
  });
});

describe("수정·삭제", () => {
  it("문의 수정과 게시물 수정을 합쳐 10분에 20회까지다", async () => {
    mocks.postFind.mockResolvedValue({ id: "p1", userId: "u1" });
    const question = () => editQuestion(request({ content: "수정" }), at({ id: "g1", questionId: "q1" }));
    const post = () => editPost(request({ caption: "수정" }), at({ id: "p1" }));
    await times(10, question, 200);
    await times(10, post, 200);
    await expectLimited(await question(), "EDIT_TOO_FREQUENT");
    await expectLimited(await post(), "EDIT_TOO_FREQUENT");
    expect(mocks.questionUpdate).toHaveBeenCalledTimes(10);
    expect(mocks.postUpdate).toHaveBeenCalledTimes(10);
  });

  it("관리자는 문의 25건을 이어서 지울 수 있다", async () => {
    signIn("admin", "admin@example.com");
    await times(25, () => deleteQuestion(request(), at({ id: "g1", questionId: "q1" })), 200);
    expect(mocks.questionDelete).toHaveBeenCalledTimes(25);
  });
});

describe("좋아요·팔로우 한도", () => {
  it("좋아요는 10분에 100번까지다", async () => {
    await times(100, (i) => like(`p${i % 20}`), 200);
    await expectLimited(await like("p99"), "LIKE_TOO_FREQUENT");
    expect(mocks.likeCreate).toHaveBeenCalledTimes(100);
  });

  it("팔로우는 10분에 30번까지다", async () => {
    await times(30, (i) => follow(`t${i % 6}`), 200);
    await expectLimited(await follow("t99"), "FOLLOW_TOO_FREQUENT");
    expect(mocks.followCreate).toHaveBeenCalledTimes(30);
  });

  it.each([
    ["좋아요", like, "LIKE_TOO_FREQUENT", mocks.likeFind],
    ["팔로우", follow, "FOLLOW_TOO_FREQUENT", mocks.followFind],
  ] as const)("같은 대상 %s는 켜고 끄기를 합쳐 한 시간에 6번이고 다른 대상은 된다", async (_name, toggle, code, find) => {
    let on = false;
    find.mockImplementation(async () => (on ? { id: "x" } : null));
    await times(6, async () => {
      const response = await toggle();
      on = !on;
      return response;
    }, 200);
    const alerts = mocks.notify.mock.calls.length;
    await expectLimited(await toggle(), code);
    expect(mocks.notify).toHaveBeenCalledTimes(alerts);
    on = false;
    expect((await toggle("other")).status).toBe(200);
  });

  it.each([
    ["좋아요", like, mocks.likeFind, mocks.likeDeleteMany],
    ["팔로우", follow, mocks.followFind, mocks.followDelete],
  ] as const)("프로필을 마치지 않은 계정의 %s 취소는 막지 않는다", async (_name, toggle, find, remove) => {
    await times(6, () => toggle(), 200);
    mocks.profile.mockResolvedValue({ kind: "incomplete" });
    find.mockResolvedValueOnce({ id: "existing" });
    remove.mockResolvedValue({ count: 1 });
    expect((await toggle()).status).toBe(200);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
