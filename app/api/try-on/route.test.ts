import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted: mock 참조를 vi.mock 호이스팅보다 먼저 초기화 (TDZ 회피)
const { authMock, runMock } = vi.hoisted(() => ({
    authMock: vi.fn(),
    runMock: vi.fn(),
}));

// 인증 모듈 mock — 실제 NextAuth/Prisma 로드 방지
vi.mock("@/auth", () => ({ auth: authMock }));
const profileGate = vi.hoisted(() => ({ require: vi.fn(async (): Promise<Response | null> => null) }));
vi.mock("@/lib/onboarding-gate", () => ({ requireCompletedProfile: profileGate.require }));
// Replicate mock — 유료 API 실제 호출 방지 (new로 호출되므로 class/constructor 필요)
vi.mock("replicate", () => ({
    default: class {
        run = runMock;
    },
}));

const { findProduct, sharedLimit } = vi.hoisted(() => ({ findProduct: vi.fn(), sharedLimit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { product: { findFirst: findProduct } } }));
vi.mock("@/lib/rate-limit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/rate-limit")>();
    sharedLimit.mockImplementation(actual.consumeSharedRateLimit);
    return { ...actual, consumeSharedRateLimit: sharedLimit };
});

import { POST, maxDuration } from "./route";
import { resetRateLimitsForTests } from "@/lib/rate-limit";

function makeReq(body: unknown): Request {
    return new Request("http://localhost/api/try-on", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
}

const VALID = {
    userImage: "data:image/png;base64,AAAA",
    productImage: "https://example.com/product.jpg",
};

/** 판매 중인 상품은 VALID의 사진 하나뿐이다. */
beforeEach(() => {
    findProduct.mockImplementation(async ({ where }: { where: { imageUrl: string; isActive: boolean } }) =>
        where.isActive === true && where.imageUrl === VALID.productImage ? { imageUrl: VALID.productImage } : null,
    );
});

describe("POST /api/try-on", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetRateLimitsForTests();
        process.env.REPLICATE_API_TOKEN = "test-token";
    });

    // 클라이언트는 사진을 base64 data URL로 통째로 실어 보낸다(TryOnContent의 canvas.toDataURL).
    // 본문 크기 상한을 JSON 기본값(100KB)으로 두면 실제 사진이 전부 413으로 막힌다 — 그 회귀를 막는다.
    it("실제 사진 크기(약 1.2MB)의 본문도 413으로 막히지 않는다", async () => {
        authMock.mockResolvedValue({ user: { id: "u1" } });
        const realisticPhoto = `data:image/jpeg;base64,${"A".repeat(1_200_000)}`;

        const res = await POST(makeReq({ ...VALID, userImage: realisticPhoto }));

        expect(res.status).not.toBe(413);
    });

    it("API key 누락은 500이고 본문에 설정 힌트 없이 공통 문구만 싣는다", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        authMock.mockResolvedValue({ user: { id: "u1" } });
        delete process.env.REPLICATE_API_TOKEN;

        const res = await POST(makeReq(VALID));

        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: "서버 오류가 발생했습니다." });
        expect(runMock).not.toHaveBeenCalled();
        vi.restoreAllMocks();
    });

    it("미인증 요청은 401이며 Replicate를 호출하지 않는다 (크레딧 보호)", async () => {
        authMock.mockResolvedValue(null);

        const res = await POST(makeReq(VALID));

        expect(res.status).toBe(401);
        expect(runMock).not.toHaveBeenCalled();
    });


    it("한 시간에 20번을 넘게 요청하면 429를 돌려준다", async () => {
        authMock.mockResolvedValue({ user: { id: "u1" } });

        for (let attempt = 0; attempt < 20; attempt += 1) {
            expect((await POST(makeReq({}))).status).toBe(400);
        }
        const blocked = await POST(makeReq(VALID));

        expect(blocked.status).toBe(429);
        expect(await blocked.json()).not.toHaveProperty("code");
        expect(runMock).not.toHaveBeenCalled();
    });

    it("인증됐으나 이미지 누락 시 400", async () => {
        authMock.mockResolvedValue({ user: { id: "u1" } });

        const res = await POST(makeReq({}));

        expect(res.status).toBe(400);
        expect(runMock).not.toHaveBeenCalled();
    });

    it("인증됐으나 사진 형식이 아닌 입력은 400", async () => {
        authMock.mockResolvedValue({ user: { id: "u1" } });

        const res = await POST(
            makeReq({ userImage: "javascript:alert(1)", productImage: "ftp://x/y" })
        );

        expect(res.status).toBe(400);
        expect(runMock).not.toHaveBeenCalled();
    });

    it("Replicate 오류 원문(요청 URL·응답 본문)은 500 응답에 싣지 않는다", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        authMock.mockResolvedValue({ user: { id: "u1" } });
        runMock.mockRejectedValue(new Error("Request to https://api.replicate.com/v1/predictions failed with status 402: {\"detail\":\"billing\"}"));

        const res = await POST(makeReq(VALID));
        const text = await res.text();

        expect(res.status).toBe(500);
        expect(JSON.parse(text)).toEqual({ error: "서버 오류가 발생했습니다." });
        expect(text).not.toContain("replicate.com");
        consoleError.mockRestore();
    });

    it("Replicate 오류의 요청 정보(Bearer 토큰)를 서버 로그에 통째로 남기지 않는다", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        authMock.mockResolvedValue({ user: { id: "u1" } });
        const apiError = Object.assign(new Error("Request failed with status 500"), {
            request: new Request("https://api.replicate.com/v1/predictions", { headers: { Authorization: "Bearer r8_secret_token" } }),
            response: new Response("{}", { status: 500 }),
        });
        runMock.mockRejectedValue(apiError);

        const res = await POST(makeReq(VALID));

        expect(res.status).toBe(500);
        const logged = consoleError.mock.calls.map((args) => JSON.stringify(args)).join(" ");
        expect(logged).not.toContain("r8_secret_token");
        expect(logged).not.toContain("Request failed with status 500");
        expect(consoleError).toHaveBeenCalledWith("Try-On Error:", { name: "Error", status: 500 });
        consoleError.mockRestore();
    });

    it("인증 + 유효 입력이면 Replicate 호출 후 output 반환", async () => {
        authMock.mockResolvedValue({ user: { id: "u1" } });
        runMock.mockResolvedValue("https://result/image.png");

        const res = await POST(makeReq(VALID));

        expect(res.status).toBe(200);
        expect(runMock).toHaveBeenCalledTimes(1);
        const json = (await res.json()) as { output: string };
        expect(json.output).toBe("https://result/image.png");
    });
});

describe("POST /api/try-on — 프로필 완료 확인", () => {
  it.each([403, 401])("완료 확인이 %i로 막으면 그대로 돌려주고 아무것도 처리하지 않는다", async (status) => {
    vi.clearAllMocks();
    resetRateLimitsForTests();
    process.env.REPLICATE_API_TOKEN = "test-token";
    authMock.mockResolvedValue({ user: { id: "member" } });
    const req = makeReq(VALID);
    profileGate.require.mockResolvedValueOnce(Response.json({ success: false, code: "ONBOARDING_REQUIRED" }, { status }));
    const response = await POST(req);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code: "ONBOARDING_REQUIRED" });
    expect(profileGate.require).toHaveBeenCalledWith("member");
    expect(req.bodyUsed).toBe(false);
    expect(runMock).not.toHaveBeenCalled();
  });
});

it("POST /api/try-on — 프로필 완료 확인에 막힌 요청은 시간당 횟수를 쓰지 않는다", async () => {
    vi.clearAllMocks();
    resetRateLimitsForTests();
    process.env.REPLICATE_API_TOKEN = "test-token";
    authMock.mockResolvedValue({ user: { id: "member" } });
    profileGate.require.mockImplementation(async () => Response.json({ code: "ONBOARDING_REQUIRED" }, { status: 403 }));
    for (let i = 0; i < 25; i++) await POST(makeReq(VALID));
    profileGate.require.mockImplementation(async () => null);
    runMock.mockResolvedValue("https://example.com/out.jpg");
    expect((await POST(makeReq(VALID))).status).not.toBe(429);
});

describe("POST /api/try-on — 하루 이용 횟수", () => {
    const as = (id: string) => authMock.mockResolvedValue({ user: { id } });
    const send = (body: unknown = VALID) => POST(makeReq(body));

    beforeEach(() => {
        vi.clearAllMocks();
        resetRateLimitsForTests();
        process.env.REPLICATE_API_TOKEN = "test-token";
        profileGate.require.mockImplementation(async () => null);
        runMock.mockReset();
        runMock.mockResolvedValue("https://example.com/out.png");
    });
    afterEach(() => vi.restoreAllMocks());

    it("계정은 하루 10번까지 이용하고, 넘은 요청은 전체 횟수를 쓰지 않는다", async () => {
        as("u1");
        for (let i = 0; i < 10; i += 1) expect((await send()).status).toBe(200);
        const blocked = await send();

        expect(blocked.status).toBe(429);
        expect(await blocked.json()).toMatchObject({ code: "TRY_ON_DAILY_LIMIT" });
        expect(runMock).toHaveBeenCalledTimes(10);
        expect(sharedLimit.mock.calls.filter(([key]) => key === "try-on:day:all")).toHaveLength(10);
        expect(sharedLimit).toHaveBeenCalledWith("try-on:day:user:u1", 10, 24 * 60 * 60 * 1000);
        expect(sharedLimit).toHaveBeenCalledWith("try-on:day:all", 100, 24 * 60 * 60 * 1000);
    });

    it("모든 계정을 합쳐 하루 100번까지 이용하고, 처음 넘었을 때만 기록한다", async () => {
        const info = vi.spyOn(console, "info").mockImplementation(() => {});
        for (let user = 0; user < 10; user += 1) {
            as(`member-${user}`);
            for (let i = 0; i < 10; i += 1) expect((await send()).status).toBe(200);
        }
        expect(info).not.toHaveBeenCalled();
        as("member-10");
        for (let i = 0; i < 2; i += 1) {
            const blocked = await send();
            expect(blocked.status).toBe(429);
            expect(await blocked.json()).toMatchObject({ code: "TRY_ON_DAILY_TOTAL_LIMIT" });
        }

        expect(runMock).toHaveBeenCalledTimes(100);
        expect(info).toHaveBeenCalledTimes(1);
        expect(info).toHaveBeenCalledWith("[try-on] daily total reached", { limit: 100 });
    });

    it.each([
        ["사진 없음", {}],
        ["https 사진", { ...VALID, userImage: "https://example.com/me.jpg" }],
        ["지원하지 않는 형식", { ...VALID, userImage: "data:image/svg+xml;base64,AAAA" }],
        ["base64가 아닌 형식", { ...VALID, userImage: "data:image/png,AAAA" }],
        ["3MB를 넘는 사진", { ...VALID, userImage: `data:image/jpeg;base64,${"A".repeat(3 * 1024 * 1024)}` }],
        ["문자열이 아닌 사진", { ...VALID, userImage: { url: "x" } }],
        ["문자열이 아닌 상품 사진", { ...VALID, productImage: { contains: "https" } }],
        ["객체가 아닌 본문", null],
    ])("%s 요청은 400이고 하루 횟수를 쓰지 않는다", async (_name, body) => {
        as("u1");
        expect((await send(body)).status).toBe(400);
        expect(sharedLimit).not.toHaveBeenCalled();
        expect(runMock).not.toHaveBeenCalled();
    });

    it("판매 중인 상품의 사진이 아니면 400이고 하루 횟수를 쓰지 않는다", async () => {
        as("u1");
        const res = await send({ ...VALID, productImage: "https://example.com/other.jpg" });

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ code: "TRY_ON_PRODUCT_CHANGED" });
        expect(findProduct).toHaveBeenCalledWith({ where: { imageUrl: "https://example.com/other.jpg", isActive: true }, select: { imageUrl: true } });
        expect(sharedLimit).not.toHaveBeenCalled();
    });

    it("외부에서 열 수 없는 상품 사진은 400이고 하루 횟수를 쓰지 않는다", async () => {
        as("u1");
        findProduct.mockResolvedValue({ imageUrl: "/products/a.png" });
        const res = await send({ ...VALID, productImage: "/products/a.png" });

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ code: "TRY_ON_PRODUCT_UNAVAILABLE" });
        expect(sharedLimit).not.toHaveBeenCalled();
    });

    it("생성에는 저장된 상품 사진 주소를 쓴다", async () => {
        as("u1");
        findProduct.mockResolvedValue({ imageUrl: "https://example.com/stored.jpg" });
        await send();

        expect(runMock.mock.calls[0]![1].input).toMatchObject({ model_image: VALID.userImage, garment_image: "https://example.com/stored.jpg" });
    });

    it("횟수를 셀 수 없으면 500이고 생성하지 않는다", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        as("u1");
        sharedLimit.mockRejectedValueOnce(new Error("db down"));

        expect((await send()).status).toBe(500);
        expect(runMock).not.toHaveBeenCalled();
    });

    it("생성이 실패해도 쓴 횟수는 그대로다", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        as("u1");
        runMock.mockRejectedValue(new Error("failed"));
        for (let i = 0; i < 10; i += 1) expect((await send()).status).toBe(500);
        expect((await send()).status).toBe(429);
    });

    it("함수 실행 상한을 요금제 최대값으로 둔다", () => {
        expect(maxDuration).toBe(300);
    });
});
