// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { POST as createPost } from "@/app/api/ootd/route";
import { PATCH as editPost, DELETE as deletePost } from "@/app/api/ootd/[id]/route";
import { POST as comment } from "@/app/api/ootd/[id]/comments/route";
import { DELETE as deleteComment } from "@/app/api/ootd/[id]/comments/[commentId]/route";
import { POST as like } from "@/app/api/ootd/[id]/like/route";
import { POST as follow } from "@/app/api/users/[id]/follow/route";
import { PATCH as readAll } from "@/app/api/notifications/read-all/route";
import { POST as review, DELETE as deleteReview } from "@/app/api/products/[id]/reviews/route";
import { POST as ask } from "@/app/api/products/[id]/questions/route";
import { PATCH as editQuestion, DELETE as deleteQuestion } from "@/app/api/products/[id]/questions/[questionId]/route";
import { POST as answer } from "@/app/api/products/[id]/questions/[questionId]/answers/route";
import { PATCH as editAnswer, DELETE as deleteAnswer } from "@/app/api/products/[id]/questions/[questionId]/answers/[answerId]/route";
import { OOTD_STORED_LIMIT } from "@/lib/ootd-policy";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(), post: vi.fn(), question: vi.fn(), answer: vi.fn(),
  comment: vi.fn(), like: vi.fn(), follow: vi.fn(), admin: vi.fn(),
  upload: vi.fn(), removePost: vi.fn(), removeReview: vi.fn(), profile: vi.fn(), auth: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/admin", () => ({ isAdmin: mocks.admin }));
vi.mock("@/lib/activity-limit", () => ({ limitActivity: async () => null }));
vi.mock("@/lib/rate-limit", () => ({
  DAY_MS: 86400000, consumeRateLimit: async () => true, consumeSharedRateLimit: async () => ({ allowed: true }),
}));
vi.mock("@/lib/onboarding-gate", () => ({
  requireCompletedProfile: async () => null,
  getProfileStatus: mocks.profile,
  profileStatusResponse: ({ kind }: { kind: string }) => kind === "complete" ? null : new Response(null, { status: 403 }),
}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ POST_PHOTO_FORMAT: {}, normalizeImage: async () => ({ ok: true, value: {} }) }));
vi.mock("@/lib/supabase-storage", () => ({
  uploadReviewImage: mocks.upload, uploadOOTDImage: mocks.upload,
  removeOOTDImagesByUrl: mocks.removePost, removeReviewImagesByUrl: mocks.removeReview,
}));

// 바깥 연결에는 쓰기 메서드를 두지 않아 잠금을 우회하면 정상 요청도 실패한다.
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
    oOTDPost: { findUnique: mocks.post, count: async () => 0 },
    oOTDComment: { findFirst: mocks.comment },
    oOTDLike: { findUnique: mocks.like },
    follow: { findUnique: mocks.follow },
    user: { findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id }) },
    product: { findUnique: async () => ({ id: "product" }) },
    question: { findUnique: mocks.question },
    answer: { findUnique: mocks.answer },
  },
}));

const tx = {
  $queryRaw: vi.fn(),
  userConsent: { findMany: vi.fn() },
  oOTDPost: { count: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  oOTDComment: { findFirst: vi.fn(), create: vi.fn(), delete: vi.fn() },
  oOTDLike: { findUnique: vi.fn(), create: vi.fn(), delete: vi.fn(), deleteMany: vi.fn(), count: vi.fn() },
  follow: { findUnique: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn() },
  notification: { create: vi.fn(), updateMany: vi.fn() },
  product: { update: vi.fn(), findUnique: vi.fn() },
  review: { findUnique: vi.fn(), upsert: vi.fn(), delete: vi.fn(), aggregate: vi.fn() },
  question: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  answer: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
};
const commit = vi.fn();
const post = { id: "post", userId: "other", imageUrls: ["old"] };
const question = { id: "question", productId: "product", userId: "other" };
const reply = { id: "answer", questionId: question.id, userId: "self", question };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "self" } });
  mocks.admin.mockReturnValue(true);
  mocks.comment.mockResolvedValue({ id: "comment", userId: "self" });
  mocks.like.mockResolvedValue({ id: "like" });
  mocks.follow.mockResolvedValue({ id: "follow" });
  mocks.profile.mockResolvedValue({ kind: "complete" });
  mocks.upload.mockResolvedValue({ publicUrl: "new" });
  mocks.removePost.mockResolvedValue(undefined);
  mocks.removeReview.mockResolvedValue(undefined);
  mocks.transaction.mockImplementation(async (operation) => {
    const result = await operation(tx);
    commit();
    return result;
  });
  tx.$queryRaw.mockImplementation((query: Prisma.Sql | TemplateStringsArray, productId?: string) =>
    "text" in query ? query.values.map((id) => ({ id })) : [{ id: productId }]);
  tx.userConsent.findMany.mockResolvedValue([]);
  mocks.post.mockResolvedValue(post);
  tx.oOTDPost.findUnique.mockResolvedValue(post);
  tx.oOTDPost.count.mockResolvedValue(0);
  tx.oOTDPost.create.mockResolvedValue({ id: post.id });
  tx.oOTDPost.update.mockResolvedValue({ id: post.id, caption: "edit" });
  tx.oOTDComment.findFirst.mockResolvedValue({ id: "comment", userId: "self" });
  tx.oOTDComment.create.mockResolvedValue({ id: "comment", user: { id: "self" }, createdAt: new Date() });
  tx.oOTDLike.findUnique.mockResolvedValue(null);
  tx.oOTDLike.create.mockResolvedValue({ id: "like" });
  tx.oOTDLike.count.mockResolvedValue(1);
  tx.follow.findUnique.mockResolvedValueOnce(null).mockResolvedValue({ id: "follow" });
  tx.follow.createMany.mockResolvedValue({ count: 1 });
  tx.follow.count.mockResolvedValue(1);
  tx.notification.updateMany.mockResolvedValue({ count: 1 });
  tx.product.findUnique.mockResolvedValue({ id: "product" });
  tx.review.findUnique.mockResolvedValue({ id: "review", imageUrls: ["keep", "old"] });
  tx.review.upsert.mockResolvedValue({ id: "review" });
  tx.review.aggregate.mockResolvedValue({ _avg: { rating: 4.25 }, _count: { _all: 2 } });
  mocks.question.mockResolvedValue(question);
  tx.question.findUnique.mockResolvedValue(question);
  tx.question.create.mockResolvedValue(question);
  tx.question.update.mockResolvedValue(question);
  mocks.answer.mockResolvedValue(reply);
  tx.answer.findUnique.mockResolvedValue(reply);
  tx.answer.create.mockResolvedValue(reply);
  tx.answer.update.mockResolvedValue(reply);
});

function request(method: string, photo = false) {
  const form = new FormData();
  form.append("images", new File(["photo"], "new.jpg", { type: "image/jpeg" }));
  form.append("keepImageUrls", "keep");
  form.append("rating", "5");
  return new NextRequest("http://localhost/api", {
    method, body: photo ? form : JSON.stringify({ caption: "edit", content: "text" }),
  });
}
function context(id = "product") {
  return { params: Promise.resolve({ id, questionId: "question", answerId: "answer", commentId: "comment" }) };
}
const cases = [
  ["글 작성", () => createPost(request("POST", true)), tx.oOTDPost.create, 200],
  ["글 수정", () => editPost(request("PATCH"), context("post")), tx.oOTDPost.update, 200],
  ["글 삭제", () => deletePost(request("DELETE"), context("post")), tx.oOTDPost.delete, 200],
  ["댓글 작성", () => comment(request("POST"), context("post")), tx.oOTDComment.create, 201, tx.oOTDPost.findUnique, "COMMENT"],
  ["댓글 삭제", () => deleteComment(request("DELETE"), context("post")), tx.oOTDComment.delete, 200, tx.oOTDPost.findUnique],
  ["좋아요", () => like(request("POST"), context("post")), tx.oOTDLike.create, 200, tx.oOTDPost.findUnique, "LIKE"],
  ["팔로우", () => follow(request("POST"), context("other")), tx.follow.createMany, 200, null, "FOLLOW"],
  ["알림 읽음", () => readAll(), tx.notification.updateMany, 200],
  ["리뷰 작성·수정", () => review(request("POST", true), context()), tx.review.upsert, 201],
  ["리뷰 삭제", () => deleteReview(request("DELETE"), context()), tx.review.delete, 200],
  ["문의 작성", () => ask(request("POST"), context()), tx.question.create, 201],
  ["문의 수정", () => editQuestion(request("PATCH"), context()), tx.question.update, 200],
  ["관리자 문의 삭제", () => deleteQuestion(request("DELETE"), context()), tx.question.delete, 200, tx.question.findUnique],
  ["답변 작성", () => answer(request("POST"), context()), tx.answer.create, 201, tx.question.findUnique],
  ["답변 수정", () => editAnswer(request("PATCH"), context()), tx.answer.update, 200, tx.answer.findUnique],
  ["답변 삭제", () => deleteAnswer(request("DELETE"), context()), tx.answer.delete, 200, tx.answer.findUnique],
] as const;

function expectNoWrites() {
  for (const [, , save] of cases) expect(save).not.toHaveBeenCalled();
  expect(tx.notification.create).not.toHaveBeenCalled();
  expect(tx.oOTDLike.delete).not.toHaveBeenCalled();
  expect(tx.oOTDLike.deleteMany).not.toHaveBeenCalled();
  expect(tx.follow.deleteMany).not.toHaveBeenCalled();
  expect(tx.product.update).not.toHaveBeenCalled();
}

for (const [name, run, save, status, original, notification] of cases) {
  describe(name, () => {
    beforeEach(() => {
      if (save === tx.oOTDPost.update || save === tx.oOTDPost.delete) {
        tx.oOTDPost.findUnique.mockResolvedValue({ ...post, userId: "self" });
      }
      if (save === tx.question.update) tx.question.findUnique.mockResolvedValue({ ...question, userId: "self" });
    });

    it("본인이 탈퇴하면 401이고 새 사진만 정리한다", async () => {
      tx.userConsent.findMany.mockResolvedValue([{ userId: "self" }]);
      const response = await run();
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ success: false, code: "MEMBER_GONE" });
      expectNoWrites();
      if (save === tx.oOTDPost.create || save === tx.review.upsert) {
        expect(mocks.upload).toHaveBeenCalledBefore(mocks.transaction);
        const remove = save === tx.oOTDPost.create ? mocks.removePost : mocks.removeReview;
        expect(remove).toHaveBeenCalledExactlyOnceWith(["new"]);
      } else {
        expect(mocks.removePost).not.toHaveBeenCalled();
        expect(mocks.removeReview).not.toHaveBeenCalled();
      }
    });

    if (original !== undefined) {
      it("상대가 탈퇴하면 404이고 저장·알림이 없다", async () => {
        tx.userConsent.findMany.mockResolvedValue([{ userId: "other" }]);
        const response = await run();
        expect(response.status).toBe(404);
        expect(await response.json()).toMatchObject({ code: "TARGET_GONE" });
        expectNoWrites();
      });
    }
    if (original) {
      it.each(["삭제", "작성자 변경"])("잠금을 기다리는 중 원본 %s 시 404로 거절한다", async (change) => {
        const changed = original === tx.answer.findUnique
          ? { ...reply, question: { ...question, userId: "changed" } }
          : { ...(original === tx.question.findUnique ? question : post), userId: "changed" };
        original.mockResolvedValueOnce(change === "삭제" ? null : changed);
        expect((await run()).status).toBe(404);
        expect(original).toHaveBeenCalledAfter(tx.userConsent.findMany);
        expectNoWrites();
      });
    }

    it("잠금 뒤 한 번만 저장하고 필요한 알림도 함께 확정한다", async () => {
      expect((await run()).status).toBe(status);
      expect(mocks.transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { isolationLevel: "ReadCommitted" });
      expect(tx.$queryRaw.mock.calls[0][0].values).toEqual(["self"]);
      if (original !== undefined) {
        expect(tx.$queryRaw.mock.calls[1][0].values).toEqual(["other"]);
        expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(tx.userConsent.findMany.mock.invocationCallOrder[0]);
      }
      expect(tx.$queryRaw).toHaveBeenCalledBefore(tx.userConsent.findMany);
      expect(tx.userConsent.findMany).toHaveBeenCalledBefore(save);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledBefore(commit);
      if (notification) {
        expect(tx.notification.create).toHaveBeenCalledExactlyOnceWith({
          data: expect.objectContaining({ recipientId: "other", actorId: "self", type: notification }),
        });
        expect(tx.notification.create).toHaveBeenCalledBefore(commit);
      } else {
        expect(tx.notification.create).not.toHaveBeenCalled();
      }
      if (save === tx.review.upsert || save === tx.review.delete) {
        const [sql, id] = tx.$queryRaw.mock.calls[1];
        expect(sql.join("?")).toMatch(/FROM "Product" WHERE "id" = \? FOR NO KEY UPDATE/);
        expect(id).toBe("product");
        expect(save.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[1]);
        expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(tx.review.aggregate.mock.invocationCallOrder[0]);
        expect(tx.product.update).toHaveBeenCalledExactlyOnceWith({
          where: { id: "product" }, data: { rating: 4.3, reviewCount: 2 },
        });
        expect(tx.product.update).toHaveBeenCalledBefore(commit);
        expect(commit).toHaveBeenCalledBefore(mocks.removeReview);
        expect(mocks.removeReview).toHaveBeenCalledExactlyOnceWith(save === tx.review.upsert ? ["old"] : ["keep", "old"]);
      }
    });
  });
}

it("업로드 중 보관 한도가 차면 새 파일만 정리한다", async () => {
  tx.oOTDPost.count.mockResolvedValue(OOTD_STORED_LIMIT);
  expect((await createPost(request("POST", true))).status).toBe(409);
  expect(mocks.removePost).toHaveBeenCalledExactlyOnceWith(["new"]);
  expectNoWrites();
});

it("평점 저장 충돌을 모두 소진해도 업로드와 새 사진 정리는 한 번씩만 한다", async () => {
  tx.product.update.mockRejectedValue({ code: "P2034" });
  const response = await review(request("POST", true), context());
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "WRITE_RETRY" });
  expect(mocks.transaction).toHaveBeenCalledTimes(4);
  expect(commit).not.toHaveBeenCalled();
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.removeReview).toHaveBeenCalledExactlyOnceWith(["new"]);
});

for (const [name, run, lookup, save, code] of [
  ["댓글 삭제", () => deleteComment(request("DELETE"), context("post")), mocks.comment, tx.oOTDComment.delete, "P2025"],
  ["질문 삭제", () => deleteQuestion(request("DELETE"), context()), mocks.question, tx.question.delete, "P2025"],
  ["답변 등록", () => answer(request("POST"), context()), mocks.question, tx.answer.create, "P2003"],
  ["답변 수정", () => editAnswer(request("PATCH"), context()), mocks.answer, tx.answer.update, "P2025"],
  ["답변 삭제", () => deleteAnswer(request("DELETE"), context()), mocks.answer, tx.answer.delete, "P2025"],
] as const) {
  it.each([403, 404])(name + " 요청을 %i로 거절할 때는 잠그지 않는다", async (status) => {
    if (status === 404) lookup.mockResolvedValueOnce(null);
    else if (lookup === mocks.comment) mocks.comment.mockResolvedValueOnce({ id: "comment", userId: "other" });
    else mocks.admin.mockReturnValue(false);
    expect((await run()).status).toBe(status);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expectNoWrites();
  });

  it(name + " 직전에 대상이 삭제되면 404로 끝낸다", async () => {
    save.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("gone", { code, clientVersion: "test" }));
    expect((await run()).status).toBe(404);
    expect(save).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
  });
}

it("질문 수정 직전에 관리자가 삭제하면 404로 끝낸다", async () => {
  tx.question.findUnique.mockResolvedValue({ ...question, userId: "self" });
  tx.question.update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("gone", { code: "P2025", clientVersion: "test" }));
  expect((await editQuestion(request("PATCH"), context())).status).toBe(404);
  expect(tx.question.update).toHaveBeenCalledTimes(1);
  expect(commit).not.toHaveBeenCalled();
});

it.each(["P2003", "P2025"])("좋아요 처리 직전에 글이 사라지면 404로 끝낸다 (%s)", async code => {
  if (code === "P2025") tx.oOTDLike.findUnique.mockResolvedValueOnce({ id: "like" });
  const save = code === "P2003" ? tx.oOTDLike.create : tx.oOTDLike.delete;
  save.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("gone", { code, clientVersion: "test" }));
  expect((await like(request("POST"), context("post"))).status).toBe(404);
  expect(save).toHaveBeenCalledTimes(1);
  expect(tx.notification.create).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
});

for (const [name, run] of [["좋아요", like], ["팔로우", follow]] as const) {
  it.each(["self", "other"])("프로필 미완료 상태에서 " + name + " 취소 시에도 %s 탈퇴를 확인한다", async (userId) => {
    mocks.profile.mockResolvedValue({ kind: "incomplete" });
    tx.userConsent.findMany.mockResolvedValue([{ userId }]);
    const response = await run(request("POST"), context(run === like ? "post" : "other"));
    expect(response.status).toBe(userId === "self" ? 401 : 403);
    expect(tx.userConsent.findMany).toHaveBeenCalledTimes(1);
    expectNoWrites();
  });
}

it("자기 글에 좋아요를 누르면 한 명만 잠그고 알림을 보내지 않는다", async () => {
  mocks.auth.mockResolvedValue({ user: { id: "other" } });
  expect((await like(request("POST"), context("post"))).status).toBe(200);
  expect(tx.$queryRaw.mock.calls[0][0].values).toEqual(["other"]);
  expect(tx.oOTDLike.create).toHaveBeenCalledTimes(1);
  expect(tx.notification.create).not.toHaveBeenCalled();
});

it("반대 방향 팔로우도 본인을 먼저 잠그고 상대를 잠근다", async () => {
  mocks.auth.mockResolvedValue({ user: { id: "other" } });
  expect((await follow(request("POST"), context("self"))).status).toBe(200);
  expect(tx.$queryRaw.mock.calls.map(([query]) => query.values)).toEqual([["other"], ["self"]]);
});

it("좋아요 중복 충돌 뒤 글쓴이가 탈퇴하면 새 요청에서 다시 저장하지 않는다", async () => {
  tx.oOTDLike.create.mockRejectedValueOnce(
    new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }),
  );
  tx.userConsent.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ userId: "other" }]);
  const response = await like(request("POST"), context("post"));
  expect(response.status).toBe(404);
  expect(mocks.transaction).toHaveBeenCalledTimes(2);
  expect(tx.oOTDLike.create).toHaveBeenCalledTimes(1);
  expect(tx.notification.create).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
});

it("재시도할 때 이미 교체된 리뷰 사진을 되살리거나 다시 지우지 않는다", async () => {
  tx.product.update.mockRejectedValueOnce({ code: "P2034" });
  tx.review.findUnique.mockResolvedValueOnce({ imageUrls: ["keep", "old"] }).mockResolvedValueOnce({ imageUrls: ["latest"] });
  expect((await review(request("POST", true), context())).status).toBe(201);
  expect(tx.review.upsert.mock.calls[1][0].update.imageUrls).toEqual(["new"]);
  expect(mocks.removeReview).toHaveBeenCalledExactlyOnceWith(["latest"]);
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledTimes(1);
});
