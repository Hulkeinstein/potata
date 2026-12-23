import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** 실제 replicate package를 가짜 네트워크에 연결해 결과가 화면에서 쓸 수 있는 주소로 나오는지 본다. */
const network = vi.hoisted(() => {
    const fetchMock = vi.fn();
    // client가 만들어질 때 전역 fetch를 가져가므로 route를 불러오기 전에 바꾼다.
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    return { fetch: fetchMock };
});
vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/onboarding-gate", () => ({ requireCompletedProfile: async () => null }));
vi.mock("@/lib/prisma", () => ({ prisma: { product: { findFirst: async () => ({ imageUrl: "https://example.com/product.jpg" }) } } }));

import { POST } from "./route";
import { resetRateLimitsForTests } from "@/lib/rate-limit";

const OUTPUT = "https://replicate.delivery/result/out.png";
type Prediction = { status: string; output: unknown };

function respond(created: Prediction, polled: Prediction = created, cancel: () => Response = () => Response.json({ id: "p1", status: "canceled", output: null })) {
    network.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith("/cancel")) return cancel();
        return Response.json({ id: "p1", ...(init?.method === "POST" ? created : polled) });
    });
}
const cancelCalls = () => network.fetch.mock.calls.filter(([input]) => String(input).endsWith("/predictions/p1/cancel")).length;
const send = () =>
    POST(
        new Request("http://localhost/api/try-on", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userImage: "data:image/jpeg;base64,AAAA", productImage: "https://example.com/product.jpg" }),
        }),
    );

describe("POST /api/try-on — 생성 결과", () => {
    beforeEach(() => {
        resetRateLimitsForTests();
        network.fetch.mockReset();
        process.env.REPLICATE_API_TOKEN = "test-token";
        vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it.each([["문자열", OUTPUT], ["배열", [OUTPUT]]])("%s 결과를 사진 주소 하나로 돌려준다", async (_name, output) => {
        respond({ status: "succeeded", output });
        const res = await send();
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ output: OUTPUT });
    });

    it("처음 응답이 처리 중이면 끝날 때까지 기다린다", async () => {
        respond({ status: "processing", output: null }, { status: "succeeded", output: [OUTPUT] });
        expect(await (await send()).json()).toEqual({ output: OUTPUT });
    });

    it.each([["빈 결과", null], ["빈 배열", []], ["https가 아닌 주소", ["http://example.com/a.png"]]])("%s는 500이고 기록을 남긴다", async (_name, output) => {
        respond({ status: "succeeded", output });
        expect((await send()).status).toBe(500);
        expect(console.error).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["취소되면", () => Response.json({ id: "p1", status: "canceled", output: null })],
        ["취소 요청이 실패해도", () => new Response("{}", { status: 404 })],
    ])("진행 확인이 실패하면 남은 생성을 취소하고, %s 500을 돌려준다", async (_name, cancel) => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        network.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
            if (String(input).endsWith("/cancel")) return cancel();
            return init?.method === "POST" ? Response.json({ id: "p1", status: "processing", output: null }) : new Response("{}", { status: 404 });
        });
        expect((await send()).status).toBe(500);
        expect(cancelCalls()).toBe(1);
        expect(console.error).toHaveBeenCalledWith("Try-On Error:", expect.objectContaining({ status: 404 }));
    });

    it("생성을 시작하지 못했으면 취소를 요청하지 않는다", async () => {
        network.fetch.mockImplementation(async () => new Response("{}", { status: 402 }));
        expect((await send()).status).toBe(500);
        expect(cancelCalls()).toBe(0);
    });

    it.each([
        ["취소되면", () => Response.json({ id: "p1", status: "canceled", output: null })],
        ["취소 요청이 실패해도", () => new Response("{}", { status: 404 })],
    ])("시간이 다 되면 생성을 취소하고, %s 504를 돌려준다", async (_name, cancel) => {
        const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
        respond({ status: "processing", output: null }, { status: "processing", output: null }, cancel);
        const res = await send();

        expect(res.status).toBe(504);
        expect(await res.json()).toMatchObject({ code: "TRY_ON_TIMEOUT" });
        expect(timeout).toHaveBeenCalledWith(270_000);
        expect(cancelCalls()).toBeGreaterThan(0);
    });
});
