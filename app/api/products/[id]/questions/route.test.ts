import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted: mock 참조를 vi.mock 호이스팅보다 먼저 초기화
const {
  authMock,
  isAdminMock,
  revalidatePathMock,
  questionFindFirstMock,
  questionFindManyMock,
  questionCountMock,
  questionCreateMock,
  productFindUniqueMock,
} = vi.hoisted(() => {
  return {
    authMock: vi.fn(),
    isAdminMock: vi.fn(),
    revalidatePathMock: vi.fn(),
    questionFindFirstMock: vi.fn(),
    questionFindManyMock: vi.fn(),
    questionCountMock: vi.fn(),
    questionCreateMock: vi.fn(),
    productFindUniqueMock: vi.fn(),
  };
});

vi.mock("@/auth", () => ({ auth: authMock }));
const profileGate = vi.hoisted(() => ({ require: vi.fn(async (): Promise<Response | null> => null) }));
vi.mock("@/lib/onboarding-gate", () => ({ requireCompletedProfile: profileGate.require }));

vi.mock("@/lib/admin", () => ({ isAdmin: isAdminMock }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async (operation: (tx: unknown) => Promise<unknown>) => operation({
      $queryRaw: async (query: { values: string[] }) => query.values.map((id) => ({ id })),
      userConsent: { findMany: async () => [] },
      question: { create: questionCreateMock },
    }),
    question: {
      findFirst: questionFindFirstMock,
      findMany: questionFindManyMock,
      count: questionCountMock,
      create: questionCreateMock,
    },
    product: {
      findUnique: productFindUniqueMock,
    },
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: revalidatePathMock,
  revalidateTag: vi.fn(),
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { GET, POST } from "./route";
import type { NextRequest } from "next/server";

beforeEach(() => resetRateLimitsForTests());

// 공통 params 헬퍼
const makeParams = (id = "1") => Promise.resolve({ id });

// GET용 fake req
function makeGetReq(productId = "1", cursor?: string): NextRequest {
  return new Request(`http://localhost/api/products/${productId}/questions${cursor ? `?cursor=${cursor}` : ""}`, {
    method: "GET",
  }) as unknown as NextRequest;
}

// POST용 fake req — JSON body
function makePostReq(body: Record<string, unknown>, productId = "1"): NextRequest {
  return new Request(`http://localhost/api/products/${productId}/questions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

// GET 응답 시 findMany가 반환하는 row fixture
const makeQuestionRow = (overrides: Record<string, unknown> = {}) => ({
  id: "q1",
  userId: "u1",
  productId: "1",
  content: "배송 기간은 어떻게 되나요?",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  user: { name: "홍길동" },
  answers: [],
  ...overrides,
});

// question.create가 반환하는 fixture
const createResult = {
  id: "q1",
  userId: "u1",
  productId: "1",
  content: "배송 기간은 어떻게 되나요?",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

describe("GET /api/products/[id]/questions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("① 정상 목록 → questions 배열 + questionCount 반환 (userName 평탄화) / 비로그인 → viewerIsAdmin false", async () => {
    // 비로그인: auth null, isAdmin false
    authMock.mockResolvedValue(null);
    isAdminMock.mockReturnValue(false);
    questionFindManyMock.mockResolvedValue([
      makeQuestionRow({ answers: [] }),
    ]);
    questionCountMock.mockResolvedValue(1);

    const res = await GET(makeGetReq(), { params: makeParams() });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.questions).toHaveLength(1);
    expect(json.data.questions[0].userName).toBe("홍길동");
    expect(json.data.questionCount).toBe(1);
    expect(json.data.viewerIsAdmin).toBe(false);
  });

  it.each([[20, null], [21, "r19"]])("%i건을 읽으면 20건과 nextCursor %s를 준다", async (count, nextCursor) => {
    authMock.mockResolvedValue(null);
    questionCountMock.mockResolvedValue(45);
    questionFindFirstMock.mockResolvedValue({ id: "before" });
    questionFindManyMock.mockResolvedValue(Array.from({ length: count }, (_, i) => (makeQuestionRow({ id: `r${i}` }))));
    const res = await GET(makeGetReq("1", "before"), { params: makeParams("1") });
    const { data } = await res.json();
    expect(data.questions).toHaveLength(20);
    expect(data.nextCursor).toBe(nextCursor);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(questionFindFirstMock).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "before", productId: "1" } }));
    expect(questionFindManyMock).toHaveBeenCalledWith(expect.objectContaining({
      where: { productId: "1" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 21, cursor: { id: "before" }, skip: 1,
    }));
  });

  it("cursor가 없어졌거나 다른 상품의 문의이면 첫 페이지를 준다", async () => {
    authMock.mockResolvedValue(null);
    questionCountMock.mockResolvedValue(45);
    questionFindFirstMock.mockResolvedValue(null);
    questionFindManyMock.mockResolvedValue([]);
    const res = await GET(makeGetReq("1", "foreign"), { params: makeParams("1") });
    expect(res.status).toBe(200);
    expect(questionFindManyMock.mock.calls[0][0]).not.toHaveProperty("cursor");
  });

  it("② 빈 목록 → questions:[], questionCount:0 / 비admin 로그인 → viewerIsAdmin false", async () => {
    // 비admin 로그인: auth 세션 있음, isAdmin false
    authMock.mockResolvedValue({ user: { id: "u1", email: "user@example.com" } });
    isAdminMock.mockReturnValue(false);
    questionFindManyMock.mockResolvedValue([]);
    questionCountMock.mockResolvedValue(0);

    const res = await GET(makeGetReq(), { params: makeParams() });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.questions).toEqual([]);
    expect(json.data.questionCount).toBe(0);
    expect(json.data.viewerIsAdmin).toBe(false);
  });

  it("③ 답변 포함 질문 → answers 평탄화 (userName 포함)", async () => {
    authMock.mockResolvedValue(null);
    isAdminMock.mockReturnValue(false);
    questionFindManyMock.mockResolvedValue([
      makeQuestionRow({
        answers: [
          {
            id: "a1",
            questionId: "q1",
            content: "약 3~5일 소요됩니다.",
            createdAt: new Date("2026-01-02T00:00:00Z"),
            updatedAt: new Date("2026-01-02T00:00:00Z"),
            user: { name: "관리자" },
          },
        ],
      }),
    ]);
    questionCountMock.mockResolvedValue(1);

    const res = await GET(makeGetReq(), { params: makeParams() });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.questions[0].answers).toHaveLength(1);
    expect(json.data.questions[0].answers[0].userName).toBe("관리자");
    expect(json.data.questions[0].answers[0].questionId).toBe("q1");
  });

  it("④-a admin 로그인 → viewerIsAdmin true", async () => {
    // admin 세션: auth에 admin 이메일, isAdmin → true
    authMock.mockResolvedValue({ user: { id: "admin1", email: "admin@example.com" } });
    isAdminMock.mockReturnValue(true);
    questionFindManyMock.mockResolvedValue([]);
    questionCountMock.mockResolvedValue(0);

    const res = await GET(makeGetReq(), { params: makeParams() });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.viewerIsAdmin).toBe(true);
  });

  it("④-b 비로그인(auth null) → viewerIsAdmin false", async () => {
    authMock.mockResolvedValue(null);
    isAdminMock.mockReturnValue(false);
    questionFindManyMock.mockResolvedValue([]);
    questionCountMock.mockResolvedValue(0);

    const res = await GET(makeGetReq(), { params: makeParams() });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.viewerIsAdmin).toBe(false);
  });
});

describe("POST /api/products/[id]/questions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("④ 정상 로그인 + 유효 content → 201 + question.create 호출", async () => {
    authMock.mockResolvedValue({ user: { id: "u1", email: "user@example.com" } });
    productFindUniqueMock.mockResolvedValue({ id: "1" });
    questionCreateMock.mockResolvedValue({ ...createResult });

    const res = await POST(
      makePostReq({ content: "배송 기간은 어떻게 되나요?" }),
      { params: makeParams() },
    );
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.success).toBe(true);
    expect(questionCreateMock).toHaveBeenCalledOnce();
    expect(revalidatePathMock).toHaveBeenCalledWith("/product/1");
  });

  it("⑤ 비로그인(auth null) → 401", async () => {
    authMock.mockResolvedValue(null);

    const res = await POST(
      makePostReq({ content: "배송 기간은?" }),
      { params: makeParams() },
    );
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.success).toBe(false);
    expect(questionCreateMock).not.toHaveBeenCalled();
  });

  it("⑥ session.user.id 없음 → 401", async () => {
    authMock.mockResolvedValue({ user: { email: "user@example.com" } }); // id 누락

    const res = await POST(
      makePostReq({ content: "배송 기간은?" }),
      { params: makeParams() },
    );
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.success).toBe(false);
    expect(questionCreateMock).not.toHaveBeenCalled();
  });

  it("⑦ content 공백만('   ') → 400", async () => {
    authMock.mockResolvedValue({ user: { id: "u1", email: "user@example.com" } });

    const res = await POST(
      makePostReq({ content: "   " }),
      { params: makeParams() },
    );
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toBe("질문 내용을 입력해 주세요.");
    expect(questionCreateMock).not.toHaveBeenCalled();
  });

  it("⑧ content 2001자 → 400", async () => {
    authMock.mockResolvedValue({ user: { id: "u1", email: "user@example.com" } });

    const res = await POST(
      makePostReq({ content: "a".repeat(2001) }),
      { params: makeParams() },
    );
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toBe("질문은 2000자 이하여야 합니다.");
    expect(questionCreateMock).not.toHaveBeenCalled();
  });

  it("⑨ 존재하지 않는 productId(product.findUnique→null) → 400", async () => {
    authMock.mockResolvedValue({ user: { id: "u1", email: "user@example.com" } });
    productFindUniqueMock.mockResolvedValue(null);

    const res = await POST(
      makePostReq({ content: "이 상품 있나요?" }),
      { params: makeParams("nonexistent") },
    );
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.success).toBe(false);
    expect(json.error).toBe("존재하지 않는 상품입니다.");
    expect(questionCreateMock).not.toHaveBeenCalled();
  });

  it("⑩ body에 userId 넣어도 create는 session.user.id 사용", async () => {
    authMock.mockResolvedValue({ user: { id: "u1", email: "user@example.com" } });
    productFindUniqueMock.mockResolvedValue({ id: "1" });
    questionCreateMock.mockResolvedValue({ ...createResult, userId: "u1" });

    const res = await POST(
      // body에 임의 userId를 포함해도 무시되어야 함
      makePostReq({ content: "배송 기간은?", userId: "malicious-id" }),
      { params: makeParams() },
    );
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.success).toBe(true);
    // create 호출 시 data.userId는 반드시 session.user.id("u1")여야 함
    expect(questionCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "u1",
        }),
      }),
    );
  });
});

describe("POST /api/products/[id]/questions — 프로필 완료 확인", () => {
  it.each([403, 401])("완료 확인이 %i로 막으면 그대로 돌려주고 아무것도 처리하지 않는다", async (status) => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ user: { id: "member" } });
    const req = makePostReq({ content: "문의합니다" });
    profileGate.require.mockResolvedValueOnce(Response.json({ success: false, code: "ONBOARDING_REQUIRED" }, { status }));
    const response = await POST(req, { params: makeParams() });
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code: "ONBOARDING_REQUIRED" });
    expect(profileGate.require).toHaveBeenCalledWith("member");
    expect(req.bodyUsed).toBe(false);
    expect(questionCreateMock).not.toHaveBeenCalled();
  });
});
