/** Dedicated ephemeral DB only. Never point this suite at a development or production database. */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const viewer = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("@/auth", () => ({ auth: async () => (viewer.id ? { user: { id: viewer.id } } : null) }));

import { GET as getQuestions } from "@/app/api/products/[id]/questions/route";
import { GET as getReviews } from "@/app/api/products/[id]/reviews/route";
import { prisma } from "@/lib/prisma";

const enabled = process.env.RUN_DISCUSSION_PAGING_INTEGRATION === "1"
  || (process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true");
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const loopback = ["127.0.0.1", "localhost"].includes(url.hostname) && ["postgres:", "postgresql:"].includes(url.protocol);
  const isolatedLocal = loopback && url.port === "55439" && ["/potata_launch_test_final", "/potata_review_test_final"].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"
    && url.port === "5432" && url.pathname === "/test";
  if (!isolatedLocal && !githubTestDatabase) throw new Error("Discussion paging integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.");
}

const COUNT = 25;
const run = randomUUID();
const productId = `it-paging-${run}`;
const userIds = Array.from({ length: COUNT }, (_, i) => `it-paging-user-${i}-${run}`);

type Page = { nextCursor: string | null; myReview?: { userId: string } | null; questions?: { id: string }[]; reviews?: { id: string }[] };
async function read(route: typeof getReviews | typeof getQuestions, cursor?: string | null): Promise<Page> {
  const suffix = cursor ? `?cursor=${cursor}` : "";
  const response = await route(new Request(`http://localhost/api${suffix}`) as NextRequest, { params: Promise.resolve({ id: productId }) });
  expect(response.status).toBe(200);
  return (await response.json()).data;
}

describe.skipIf(!enabled)("상품 문의·리뷰 나눠 받기 (실 DB)", () => {
  beforeAll(async () => {
    // 모두 같은 시각으로 만들어 두 번째 정렬 기준이 실제로 쓰이게 한다.
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    await prisma.user.createMany({ data: userIds.map((id) => ({ id, email: `${id}@example.test`, name: "Paging" })) });
    await prisma.product.create({ data: { id: productId, name: "Paging", brand: "QA", price: 100, imageUrl: "/qa.jpg", category: "Top" } });
    await prisma.question.createMany({ data: userIds.map((userId) => ({ userId, productId, content: "질문", createdAt })) });
    await prisma.review.createMany({ data: userIds.map((userId) => ({ userId, productId, rating: 5, createdAt })) });
  });
  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  it.each([
    ["문의", getQuestions, "questions"],
    ["리뷰", getReviews, "reviews"],
  ] as const)("같은 시각의 %s 25건을 중복과 누락 없이 두 번에 받는다", async (_name, route, key) => {
    viewer.id = null;
    const first = await read(route);
    const second = await read(route, first.nextCursor);
    expect([first[key]?.length, second[key]?.length, second.nextCursor]).toEqual([20, 5, null]);
    expect(new Set([...(first[key] ?? []), ...(second[key] ?? [])].map((item) => item.id)).size).toBe(COUNT);
  });

  it("본인 리뷰가 두 번째 페이지에 있어도 첫 페이지에서 함께 받는다", async () => {
    viewer.id = null;
    const second = await read(getReviews, (await read(getReviews)).nextCursor);
    const own = await prisma.review.findUniqueOrThrow({ where: { id: second.reviews?.[0]?.id } });
    viewer.id = own.userId;
    expect((await read(getReviews)).myReview).toMatchObject({ userId: own.userId });
  });
});
