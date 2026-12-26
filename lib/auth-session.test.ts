// @vitest-environment node
import { createHash } from "node:crypto";
import { decode, encode } from "@auth/core/jwt";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// next-auth는 mock하지 않는다 — 실제 auth()가 로그인 확인 결과를 어떻게 다루는지 본다.
const SECRET = "auth-session-test-secret";
const { findUnique, requestHeaders } = vi.hoisted(() => {
  vi.stubEnv("AUTH_SECRET", "auth-session-test-secret");
  vi.stubEnv("AUTH_URL", undefined);
  vi.stubEnv("NEXTAUTH_URL", undefined);
  vi.stubEnv("AUTH_TRUST_HOST", "true");
  return { findUnique: vi.fn(), requestHeaders: { current: new Headers() } };
});
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique } } }));

import { auth, handlers } from "@/auth";
import { SESSION_MAX_LIFETIME_SECONDS } from "./auth-providers";
import { resetRateLimitsForTests } from "./rate-limit";
import { sessionStamp } from "./session-stamp";

const HTTP_COOKIE = "authjs.session-token";
const HTTPS_COOKIE = "__Secure-authjs.session-token";
const SIGN_IN_ID = "8d0f7f0e-2d0b-4c53-9b1a-0d6b0c1c2a10";
const member = { name: "Member", avatar: "member.png", passwordHash: "$2a$10$stored" };
const nowSeconds = () => Math.floor(Date.now() / 1000);
const liveToken = (overrides: Record<string, unknown> = {}) => ({
  sub: "u1", name: "Member", email: "a@b.com", picture: "member.png", id: "u1", googleAuthTime: 1_700_000_000,
  sessionStamp: sessionStamp("u1", member.passwordHash), signedInAt: nowSeconds() - 60, signInId: SIGN_IN_ID,
  ...overrides,
});

async function sessionCookie(token: Record<string, unknown>, name = HTTP_COOKIE) {
  return `${name}=${await encode({ token, secret: SECRET, salt: name })}`;
}
function useRequest(cookie: string, proto = "http") {
  requestHeaders.current = new Headers({ host: "localhost:3000", "x-forwarded-proto": proto, cookie });
}
function csrf() {
  const value = "csrf-token-value";
  return { value, cookie: `authjs.csrf-token=${value}|${createHash("sha256").update(`${value}${SECRET}`).digest("hex")}` };
}
function setCookieValue(response: Response, name: string) {
  const line = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`));
  return line?.slice(name.length + 1).split(";")[0];
}

beforeEach(() => {
  findUnique.mockReset().mockResolvedValue(member);
  resetRateLimitsForTests();
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => vi.unstubAllEnvs());

describe("auth() — 로그인 확인", () => {
  it("현재 상태와 같으면 session을 돌려주고 회원을 한 번만 읽는다", async () => {
    useRequest(await sessionCookie(liveToken()));

    const session = await auth();

    expect(session?.user).toEqual({ id: "u1", name: "Member", email: "a@b.com", image: "member.png" });
    expect(session?.googleAuthTime).toBe(1_700_000_000);
    expect(findUnique).toHaveBeenCalledOnce();
  });

  it("session에 상태 값·로그인 시각·식별자가 없다", async () => {
    const token = liveToken();
    useRequest(await sessionCookie(token));

    const session = await auth();

    expect(Object.keys(session ?? {}).sort()).toEqual(["expires", "googleAuthTime", "user"]);
    const text = JSON.stringify(session);
    for (const hidden of ["sessionStamp", "signedInAt", "signInId", token.sessionStamp, SIGN_IN_ID, String(token.signedInAt)]) expect(text).not.toContain(hidden);
  });

  it("https 요청의 cookie 이름에서도 같게 동작한다", async () => {
    useRequest(await sessionCookie(liveToken(), HTTPS_COOKIE), "https");
    expect((await auth())?.user.id).toBe("u1");

    findUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    expect(await auth()).toBeNull();
  });

  it.each([
    ["저장된 비밀번호 값이 바뀐", liveToken(), { ...member, passwordHash: "$2a$10$changed" }],
    ["회원 행이 없는", liveToken(), null],
    ["상태 값이 없는", liveToken({ sessionStamp: undefined }), member],
    ["로그인 시각이 없는", liveToken({ signedInAt: undefined }), member],
    ["로그인 식별자가 없는", liveToken({ signInId: undefined }), member],
    ["90일이 지난", liveToken({ signedInAt: nowSeconds() - SESSION_MAX_LIFETIME_SECONDS - 5 }), member],
  ])("%s 로그인은 null", async (_label, token, row) => {
    findUnique.mockResolvedValue(row);
    useRequest(await sessionCookie(token));
    expect(await auth()).toBeNull();
  });

  it("조회가 실패하면 null이고 종류와 코드만 남긴다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    findUnique.mockRejectedValue(Object.assign(new Error("connect failed for a@b.com"), { code: "P1001" }));
    useRequest(await sessionCookie(liveToken()));

    expect(await auth()).toBeNull();
    expect(consoleError.mock.calls).toEqual([["[auth] session check failed:", { name: "Error", code: "P1001" }]]);
  });

  it("cookie가 없으면 조회하지 않고 null", async () => {
    useRequest("");
    expect(await auth()).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();
  });
});

describe("/api/auth/session", () => {
  const request = (cookie: string, init: { method?: string; body?: string } = {}) =>
    new NextRequest("http://localhost:3000/api/auth/session", { ...init, headers: { cookie, "content-type": "application/json" } });

  it("응답에 상태 값·로그인 시각·식별자가 없다", async () => {
    const token = liveToken();
    const response = await handlers.GET(request(await sessionCookie(token)));
    const text = await response.text();

    expect(JSON.parse(text)).toMatchObject({ user: { id: "u1", name: "Member", email: "a@b.com", image: "member.png" } });
    for (const hidden of ["sessionStamp", "signedInAt", "signInId", token.sessionStamp, SIGN_IN_ID]) expect(text).not.toContain(hidden);
  });

  it("통과하지 못한 로그인은 null을 돌려주고 cookie를 지운다", async () => {
    findUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    const response = await handlers.GET(request(await sessionCookie(liveToken())));

    expect(await response.json()).toBeNull();
    expect(setCookieValue(response, HTTP_COOKIE)).toBe("");
  });

  it("update는 이름·사진만 바꾸고 상태 값·로그인 시각·식별자는 그대로 다시 싣는다", async () => {
    const token = liveToken({ name: "Old", picture: "old.png" });
    const { value, cookie } = csrf();
    const response = await handlers.POST(request(`${await sessionCookie(token)}; ${cookie}`, { method: "POST", body: JSON.stringify({ csrfToken: value, data: {} }) }));

    expect(await response.json()).toMatchObject({ user: { id: "u1", name: "Member", image: "member.png" } });
    const renewed = await decode({ token: setCookieValue(response, HTTP_COOKIE), secret: SECRET, salt: HTTP_COOKIE });
    expect(renewed).toMatchObject({ id: "u1", name: "Member", picture: "member.png", sessionStamp: token.sessionStamp, signedInAt: token.signedInAt, signInId: SIGN_IN_ID });
  });

  it("update도 현재 상태와 다르면 null을 돌려주고 cookie를 지운다", async () => {
    findUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    const { value, cookie } = csrf();
    const response = await handlers.POST(request(`${await sessionCookie(liveToken())}; ${cookie}`, { method: "POST", body: JSON.stringify({ csrfToken: value, data: {} }) }));

    expect(await response.json()).toBeNull();
    expect(setCookieValue(response, HTTP_COOKIE)).toBe("");
  });
});

describe("이메일 로그인부터 다음 확인까지", () => {
  async function signIn(passwordHash: string) {
    findUnique.mockResolvedValue({ id: "u1", email: "a@b.com", emailVerified: true, ...member, passwordHash });
    const { value, cookie } = csrf();
    const response = await handlers.POST(new NextRequest("http://localhost:3000/api/auth/callback/credentials", {
      method: "POST",
      headers: { cookie, "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "203.0.113.7" },
      body: new URLSearchParams({ csrfToken: value, email: "a@b.com", password: "correct-password" }),
    }));
    return setCookieValue(response, HTTP_COOKIE);
  }

  it("로그인으로 받은 cookie는 통과하고, 저장된 값이 바뀌면 다음 확인에서 null", async () => {
    const passwordHash = await bcrypt.hash("correct-password", 4);
    const value = await signIn(passwordHash);
    expect(value).toBeTruthy();
    const token = await decode({ token: value, secret: SECRET, salt: HTTP_COOKIE });
    expect(token).toMatchObject({ id: "u1", sessionStamp: sessionStamp("u1", passwordHash) });
    expect(typeof token?.signedInAt).toBe("number");
    expect(typeof token?.signInId).toBe("string");

    findUnique.mockResolvedValue({ ...member, passwordHash });
    useRequest(`${HTTP_COOKIE}=${value}`);
    expect((await auth())?.user.id).toBe("u1");

    findUnique.mockResolvedValue({ ...member, passwordHash: await bcrypt.hash("new-password", 4) });
    expect(await auth()).toBeNull();
  });

  it("비밀번호가 틀리면 cookie를 받지 못한다", async () => {
    expect(await signIn(await bcrypt.hash("another-password", 4))).toBeFalsy();
  });
});
