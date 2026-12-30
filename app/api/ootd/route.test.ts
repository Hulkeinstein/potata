import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import sharp from "sharp";

const { authMock, postCount, sharedLimit, postCreate, postFindMany, uploadMock, removeMock, productFindMany } =
  vi.hoisted(() => ({
    authMock: vi.fn(),
    postCount: vi.fn(),
    sharedLimit: vi.fn(),
    postCreate: vi.fn(),
    postFindMany: vi.fn(),
    uploadMock: vi.fn(),
    removeMock: vi.fn(),
    productFindMany: vi.fn(),
  }));

vi.mock("@/auth", () => ({ auth: authMock }));
const profileGate = vi.hoisted(() => ({ require: vi.fn(async (): Promise<Response | null> => null) }));
vi.mock("@/lib/onboarding-gate", () => ({ requireCompletedProfile: profileGate.require }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: async ({ values }: { values: string[] }) => values.map((id) => ({ id })),
    userConsent: { findMany: async () => [] },
    $transaction(callback: (tx: unknown) => Promise<unknown>) { return callback(this); },
    oOTDPost: { create: postCreate, findMany: postFindMany, count: postCount },
    product: { findMany: productFindMany },
  },
}));
vi.mock("@/lib/supabase-storage", () => ({
  uploadOOTDImage: uploadMock,
  removeOOTDImagesByUrl: removeMock,
  publicUrlToPath: vi.fn(),
}));
vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rate-limit")>();
  sharedLimit.mockImplementation(actual.consumeSharedRateLimit);
  return { ...actual, consumeSharedRateLimit: sharedLimit };
});

import { POST, GET } from "./route";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import type { NextRequest } from "next/server";
import { multipartBodyLimit } from "@/lib/request-body";

// 라우트가 사진을 실제로 디코드하므로 sharp로 만든 진짜 이미지를 쓴다.
let jpegBytes: Uint8Array<ArrayBuffer>;
beforeAll(async () => {
  jpegBytes = new Uint8Array(await sharp({ create: { width: 40, height: 30, channels: 3, background: "teal" } }).jpeg().toBuffer());
});
function jpeg(name = "a.jpg"): File {
  return new File([jpegBytes], name, { type: "image/jpeg" });
}
// 라우트는 req.formData()만 호출하므로, 멀티파트 round-trip 대신 formData()를 가진 fake req로 주입
// (jsdom 환경에서 Request(body: FormData) → formData() 파싱이 불안정하므로 안정적인 방식)
function postReq(files: File[], fields: Record<string, string | string[]> = {}): NextRequest {
  const fd = new FormData();
  for (const f of files) fd.append("images", f);
  for (const [k, v] of Object.entries(fields)) {
    (Array.isArray(v) ? v : [v]).forEach((val) => fd.append(k, val));
  }
  return { url: "http://localhost/api/ootd", headers: new Headers(), formData: async () => fd } as unknown as NextRequest;
}
function getReq(params?: { cursor?: string; tab?: string }): NextRequest {
  const u = new URL("http://localhost/api/ootd");
  if (params?.cursor) u.searchParams.set("cursor", params.cursor);
  if (params?.tab) u.searchParams.set("tab", params.tab);
  return new Request(u) as unknown as NextRequest;
}

interface FeedJson {
  data: {
    items: Array<{
      likeCount: number;
      commentCount: number;
      isLiked: boolean;
      author: { name: string };
      products: Array<{ id: string; name: string; brand: string; imageUrl: string }>;
    }>;
    nextCursor: string | null;
  };
}

describe("POST /api/ootd", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitsForTests();
    postCount.mockResolvedValue(0);
    productFindMany.mockImplementation(async ({ where }: { where: { id: { in: string[] }; isActive: boolean } }) =>
      where.id.in.filter((id) => !(where.isActive && id === "hidden") && id !== "999").map((id) => ({ id })),
    );
  });

  it("미인증은 401, 업로드 미호출", async () => {
    authMock.mockResolvedValue(null);
    const res = await POST(postReq([jpeg()]));
    expect(res.status).toBe(401);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  // route와 같은 방식으로 파생한다 — 상한이 조용히 줄면 아래 정상 케이스가 먼저 깨진다.
  const OOTD_BODY_LIMIT = multipartBodyLimit(5 * 1024 * 1024, 5);

  it("5장 분량(약 25MB)을 선언해도 통과한다 — 허용 장수만큼은 받아야 한다", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    const req = postReq([jpeg()]);
    Object.defineProperty(req, "headers", {
      value: new Headers({ "content-length": String(5 * 1024 * 1024 * 5) }),
    });

    const res = await POST(req);

    expect(res.status).not.toBe(413);
  });

  it("본문이 상한보다 크다고 선언되면 413, 업로드 미호출", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    const req = postReq([jpeg()]);
    Object.defineProperty(req, "headers", {
      value: new Headers({ "content-length": String(OOTD_BODY_LIMIT + 1) }),
    });

    const res = await POST(req);

    expect(res.status).toBe(413);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("이미지 0장은 400", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    const res = await POST(postReq([]));
    expect(res.status).toBe(400);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("허용 안 된 형식(gif)은 400, 업로드 미호출", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    const gif = new File([new Uint8Array(10)], "a.gif", { type: "image/gif" });
    const res = await POST(postReq([gif]));
    expect(res.status).toBe(400);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("png라고 선언했지만 내용이 이미지가 아니면 400, 업로드 미호출", async () => {
    // 공개 버킷에 HTML 등을 이미지 확장자로 올려 배포하는 것을 막는다.
    authMock.mockResolvedValue({ user: { id: "u1" } });
    const fake = new File(["<html>alert(1)</html>"], "a.png", { type: "image/png" });
    const res = await POST(postReq([fake]));
    expect(res.status).toBe(400);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("선언된 형식과 내용이 달라도 읽을 수 있으면 저장 형식(WebP)으로 올린다", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    uploadMock.mockResolvedValue({ path: "u1/a.jpg", publicUrl: "https://x/p/a.jpg" });
    postCreate.mockResolvedValue({ id: "post1" });
    const mislabeled = new File([jpeg()], "a.png", { type: "image/png" }); // 내용은 JPEG

    const res = await POST(postReq([mislabeled]));

    expect(res.status).toBe(200);
    expect(uploadMock.mock.calls[0][1]).toMatchObject({ contentType: "image/webp", ext: "webp" });
  });

  it("5MB 초과는 400", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    const res = await POST(postReq([new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.jpg", { type: "image/jpeg" })]));
    expect(res.status).toBe(400);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("존재하지 않는 태그 상품은 400(업로드 전 차단)", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    const res = await POST(postReq([jpeg()], { productIds: "999" }));
    expect(res.status).toBe(400);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("정상: 여러 장 업로드 후 post 생성 200", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    uploadMock
      .mockResolvedValueOnce({ path: "u1/a.jpg", publicUrl: "https://x/p/a.jpg" })
      .mockResolvedValueOnce({ path: "u1/b.jpg", publicUrl: "https://x/p/b.jpg" });
    postCreate.mockResolvedValue({ id: "post1" });

    const res = await POST(postReq([jpeg("a.jpg"), jpeg("b.jpg")], { caption: "fit", productIds: "1" }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { id: string } };
    expect(json.data.id).toBe("post1");
    expect(uploadMock).toHaveBeenCalledTimes(2);
    const arg = postCreate.mock.calls[0][0] as { data: { imageUrls: string[] } };
    expect(arg.data.imageUrls).toEqual(["https://x/p/a.jpg", "https://x/p/b.jpg"]);
  });

  it("DB 생성 실패 시 업로드분 보상 삭제 + 500", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    uploadMock.mockResolvedValue({ path: "u1/a.jpg", publicUrl: "https://x/p/a.jpg" });
    postCreate.mockRejectedValue(new Error("db down"));
    removeMock.mockResolvedValue(undefined);

    const res = await POST(postReq([jpeg()]));
    expect(res.status).toBe(500);
    expect(removeMock).toHaveBeenCalledWith(["https://x/p/a.jpg"]);
  });

  it("보상 삭제가 실패해도 500은 그대로이고 compensation warn을 남긴다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    authMock.mockResolvedValue({ user: { id: "u1" } });
    uploadMock.mockResolvedValue({ path: "u1/a.jpg", publicUrl: "https://x/p/a.jpg" });
    postCreate.mockRejectedValue(new Error("db down"));
    removeMock.mockRejectedValue(new Error("storage down"));

    const res = await POST(postReq([jpeg()]));

    expect(res.status).toBe(500);
    expect(warn).toHaveBeenCalledWith("[ootd POST] compensation cleanup failed", { name: "Error" });
    vi.restoreAllMocks();
  });
});

describe("POST /api/ootd — 한도와 사진 처리 순서", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitsForTests();
    authMock.mockResolvedValue({ user: { id: "u1" } });
    postCount.mockResolvedValue(0);
    productFindMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map((id) => ({ id })));
    uploadMock.mockResolvedValue({ path: "u1/a.webp", publicUrl: "https://x/p/a.webp" });
    postCreate.mockResolvedValue({ id: "post1" });
  });

  it("큰 사진은 긴 변 1600 이하로 줄고 위치 정보 없이 바로 선 채 저장된다", async () => {
    const photo = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: "teal" } })
      .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "25/1 12/1 0/1" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(photo).metadata()).exif).toBeDefined();

    const res = await POST(postReq([new File([new Uint8Array(photo)], "a.jpg", { type: "image/jpeg" })]));

    expect(res.status).toBe(200);
    const stored = await sharp(new Uint8Array(uploadMock.mock.calls[0][1].data)).metadata();
    expect(stored).toMatchObject({ format: "webp", width: 800, height: 1600 });
    expect([stored.exif, stored.xmp, stored.orientation]).toEqual([undefined, undefined, undefined]);
  });

  it("앞 3바이트만 사진인 파일은 400이고 하루 횟수를 쓰지 않는다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fake = new Uint8Array(500);
    fake.set([0xff, 0xd8, 0xff]);
    const res = await POST(postReq([jpeg(), new File([fake], "b.jpg", { type: "image/jpeg" })]));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "IMAGE_UNREADABLE" });
    expect(uploadMock).not.toHaveBeenCalled();
    expect(sharedLimit).not.toHaveBeenCalled();
    vi.mocked(console.warn).mockRestore();
  });

  it("전송 중 줄바꿈이 CRLF로 바뀌어도 화면과 같은 글자 수로 세고 원래 줄바꿈으로 저장한다", async () => {
    const written = (("가".repeat(99) + "\n").repeat(20)).slice(0, -1) + "가";
    expect(written).toHaveLength(2000);
    expect((await POST(postReq([jpeg()], { caption: written.replace(/\n/g, "\r\n") }))).status).toBe(200);
    expect(postCreate.mock.calls[0][0].data.caption).toBe(written);
  });

  it("글 2000자와 태그 10개는 통과한다", async () => {
    const productIds = Array.from({ length: 10 }, (_, i) => `p${i}`);
    expect((await POST(postReq([jpeg()], { caption: "가".repeat(2000), productIds }))).status).toBe(200);
    expect(productFindMany).toHaveBeenCalledTimes(1);
    expect(productFindMany.mock.calls[0][0].where).toEqual({ id: { in: productIds }, isActive: true });
  });

  it.each([
    ["글 2001자", { caption: "가".repeat(2001) }],
    ["태그 11개", { productIds: Array.from({ length: 11 }, (_, i) => `p${i}`) }],
  ])("%s는 사진을 읽기 전에 400", async (_name, fields) => {
    const file = jpeg();
    const read = vi.spyOn(file, "arrayBuffer");
    const res = await POST(postReq([file], fields));
    expect(res.status).toBe(400);
    expect(read).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("판매하지 않는 상품 태그는 400", async () => {
    productFindMany.mockResolvedValue([{ id: "p1" }]);
    expect((await POST(postReq([jpeg()], { productIds: ["p1", "hidden"] }))).status).toBe(400);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it("깨진 본문은 400", async () => {
    const req = postReq([]);
    vi.spyOn(req, "formData").mockRejectedValue(new TypeError("bad multipart"));
    expect((await POST(req)).status).toBe(400);
  });

  it("하루 10개까지 올리고 11번째는 429, 다른 계정은 영향이 없다", async () => {
    for (let i = 0; i < 10; i++) expect((await POST(postReq([jpeg()]))).status).toBe(200);
    const res = await POST(postReq([jpeg()]));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: "OOTD_DAILY_LIMIT" });
    expect(uploadMock).toHaveBeenCalledTimes(10);
    authMock.mockResolvedValue({ user: { id: "u2" } });
    expect((await POST(postReq([jpeg()]))).status).toBe(200);
  });

  it("보관 99개는 통과하고 100개면 본문을 읽기 전에 409", async () => {
    postCount.mockResolvedValue(99);
    expect((await POST(postReq([jpeg()]))).status).toBe(200);
    expect(postCount).toHaveBeenCalledWith({ where: { userId: "u1" } });
    postCount.mockResolvedValue(100);
    const req = postReq([jpeg()]);
    const formData = vi.spyOn(req, "formData");
    const res = await POST(req);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "OOTD_STORED_LIMIT" });
    expect(formData).not.toHaveBeenCalled();
  });

  it("10분에 21번째 요청은 본문을 읽기 전에 429", async () => {
    for (let i = 0; i < 20; i++) expect((await POST(postReq([]))).status).toBe(400);
    const req = postReq([jpeg()]);
    const formData = vi.spyOn(req, "formData");
    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: "OOTD_TOO_FREQUENT" });
    expect(formData).not.toHaveBeenCalled();
  });

  it("하루 횟수를 셀 수 없으면 500이고 올리지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sharedLimit.mockRejectedValueOnce(new Error("db down"));
    expect((await POST(postReq([jpeg()]))).status).toBe(500);
    expect(uploadMock).not.toHaveBeenCalled();
    vi.mocked(console.error).mockRestore();
  });

  it("두 번째 업로드가 실패하면 먼저 올라간 사진을 지운다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    removeMock.mockResolvedValue(undefined);
    uploadMock.mockReset();
    uploadMock.mockResolvedValueOnce({ path: "1", publicUrl: "https://x/p/1.webp" }).mockRejectedValueOnce(new Error("storage down"));
    expect((await POST(postReq([jpeg(), jpeg(), jpeg()]))).status).toBe(500);
    expect(removeMock).toHaveBeenCalledWith(["https://x/p/1.webp"]);
    expect(postCreate).not.toHaveBeenCalled();
    vi.mocked(console.error).mockRestore();
  });
});

describe("GET /api/ootd", () => {
  beforeEach(() => vi.clearAllMocks());

  // ── tab=all (기본) — 비로그인 공개 ───────────────────────────────────────

  it("tab=all 비로그인(auth null) → 200, 전체 피드 반환(인증 불필요)", async () => {
    authMock.mockResolvedValue(null);
    postFindMany.mockResolvedValue([]);
    const res = await GET(getReq({ tab: "all" }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as FeedJson;
    expect(json.data.items).toHaveLength(0);
  });

  it("tab=all 비로그인 → isLiked false(likes 빈 배열 → false)", async () => {
    authMock.mockResolvedValue(null);
    postFindMany.mockResolvedValue([
      {
        id: "p1",
        imageUrls: ["i1"],
        caption: "c",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        user: { id: "u2", name: "B", handle: null, avatar: null },
        products: [],
        likes: [], // 비로그인 → "__none__" userId로 조회 → 항상 빈 배열
        _count: { likes: 5, comments: 2 },
      },
    ]);
    const res = await GET(getReq()); // tab 파라미터 없음 = all
    expect(res.status).toBe(200);
    const json = (await res.json()) as FeedJson;
    expect(json.data.items[0].isLiked).toBe(false);
  });

  // ── tab=following — 인증 필수 ────────────────────────────────────────────

  it("tab=following 비로그인 → 401, findMany 미호출", async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(getReq({ tab: "following" }));
    expect(res.status).toBe(401);
    expect(postFindMany).not.toHaveBeenCalled();
  });

  it("tab=following 로그인 → 200, findMany where에 followers.some.followerId 포함", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    postFindMany.mockResolvedValue([]);
    const res = await GET(getReq({ tab: "following" }));
    expect(res.status).toBe(200);

    // findMany 호출 인자에서 where 절 확인 — 팔로잉 필터 적용
    const callArg = postFindMany.mock.calls[0][0] as {
      where: { user?: { followers?: { some?: { followerId?: string } } } };
    };
    expect(callArg.where?.user?.followers?.some?.followerId).toBe("u1");
  });

  // ── 피드 매핑 (기존 유지) ─────────────────────────────────────────────────

  it("피드 매핑: likeCount/commentCount/isLiked/author/products(Pick)", async () => {
    authMock.mockResolvedValue({ user: { id: "u1" } });
    postFindMany.mockResolvedValue([
      {
        id: "p1",
        imageUrls: ["i1"],
        caption: "c",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        user: { id: "u2", name: "B", handle: null, avatar: null },
        products: [{ product: { id: "1", name: "N", brand: "Br", imageUrl: "img", description: "x" } }],
        likes: [{ id: "l1" }],
        _count: { likes: 3, comments: 7 },
      },
    ]);
    const res = await GET(getReq());
    expect(res.status).toBe(200);
    const json = (await res.json()) as FeedJson;
    expect(json.data.items).toHaveLength(1);
    expect(json.data.items[0].likeCount).toBe(3);
    expect(json.data.items[0].commentCount).toBe(7);
    expect(json.data.items[0].isLiked).toBe(true);
    expect(json.data.items[0].author.name).toBe("B");
    expect(json.data.items[0].products[0]).toEqual({ id: "1", name: "N", brand: "Br", imageUrl: "img" });
    expect(json.data.nextCursor).toBeNull(); // 1개 < FEED_TAKE
  });
});

describe("POST /api/ootd — 프로필 완료 확인", () => {
  it.each([403, 401])("완료 확인이 %i로 막으면 그대로 돌려주고 아무것도 처리하지 않는다", async (status) => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ user: { id: "member" } });
    const req = postReq([jpeg()]);
    const formData = vi.spyOn(req, "formData");
    profileGate.require.mockResolvedValueOnce(Response.json({ success: false, code: "ONBOARDING_REQUIRED" }, { status }));
    const response = await POST(req);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code: "ONBOARDING_REQUIRED" });
    expect(profileGate.require).toHaveBeenCalledWith("member");
    expect(formData).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
    expect(postCreate).not.toHaveBeenCalled();
  });
});
