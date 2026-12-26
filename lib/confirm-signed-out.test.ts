import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmSignedOut } from "./confirm-signed-out";

const reply = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "application/json" } });
afterEach(() => vi.unstubAllGlobals());

describe("confirmSignedOut", () => {
  it("200과 null일 때만 로그인이 끝난 것으로 본다", async () => {
    const fetchMock = vi.fn(async () => reply(200, "null"));
    vi.stubGlobal("fetch", fetchMock);

    expect(await confirmSignedOut()).toBe(true);
    expect(fetchMock.mock.calls).toEqual([["/api/auth/session", { cache: "no-store" }]]);
  });

  it.each([
    ["확인하지 못한 응답(503)", () => reply(503, "null")],
    ["서버 오류(500)", () => reply(500, "Internal Server Error")],
    ["로그인이 유지된 응답", () => reply(200, JSON.stringify({ user: { id: "u1" } }))],
    ["읽을 수 없는 본문", () => reply(200, "<html>")],
  ])("%s은 끝난 것으로 보지 않는다", async (_label, response) => {
    vi.stubGlobal("fetch", vi.fn(async () => response()));
    expect(await confirmSignedOut()).toBe(false);
  });

  it("연결에 실패하면 끝난 것으로 보지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await confirmSignedOut()).toBe(false);
  });
});
