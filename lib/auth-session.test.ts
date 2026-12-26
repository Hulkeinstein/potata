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

import { GET, POST } from "@/app/api/auth/[...nextauth]/route";
import { auth, authMiddleware } from "@/auth";
import middleware from "@/middleware";
import { SESSION_MAX_LIFETIME_SECONDS } from "./auth-providers";
import { SessionCheckUnavailableError } from "./session-check";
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
const dbDown = () => findUnique.mockRejectedValue(Object.assign(new Error("connect failed for a@b.com"), { code: "P1001" }));
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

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

  it("조회가 실패하면 던지고 종류와 코드만 한 번 남긴다", async () => {
    const consoleError = quiet();
    dbDown();
    useRequest(await sessionCookie(liveToken()));

    await expect(auth()).rejects.toBeInstanceOf(SessionCheckUnavailableError);
    expect(consoleError.mock.calls).toEqual([["[auth] session check failed:", { name: "Error", code: "P1001" }]]);
  });

  it("표시가 든 token을 보내도 조회를 건너뛰지 않는다", async () => {
    useRequest(await sessionCookie(liveToken({ checkUnavailable: true })));
    expect((await auth())?.user.id).toBe("u1");
    expect(findUnique).toHaveBeenCalledOnce();

    findUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    expect(await auth()).toBeNull();

    quiet();
    dbDown();
    await expect(auth()).rejects.toBeInstanceOf(SessionCheckUnavailableError);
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
    const response = await GET(request(await sessionCookie(token)));
    const text = await response.text();

    expect(JSON.parse(text)).toMatchObject({ user: { id: "u1", name: "Member", email: "a@b.com", image: "member.png" } });
    for (const hidden of ["sessionStamp", "signedInAt", "signInId", token.sessionStamp, SIGN_IN_ID]) expect(text).not.toContain(hidden);
  });

  it("통과하지 못한 로그인은 null을 돌려주고 cookie를 지운다", async () => {
    findUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    const response = await GET(request(await sessionCookie(liveToken())));

    expect(await response.json()).toBeNull();
    expect(setCookieValue(response, HTTP_COOKIE)).toBe("");
  });

  it("update는 이름·사진만 바꾸고 상태 값·로그인 시각·식별자는 그대로 다시 싣는다", async () => {
    const token = liveToken({ name: "Old", picture: "old.png" });
    const { value, cookie } = csrf();
    const response = await POST(request(`${await sessionCookie(token)}; ${cookie}`, { method: "POST", body: JSON.stringify({ csrfToken: value, data: {} }) }));

    expect(await response.json()).toMatchObject({ user: { id: "u1", name: "Member", image: "member.png" } });
    const renewed = await decode({ token: setCookieValue(response, HTTP_COOKIE), secret: SECRET, salt: HTTP_COOKIE });
    expect(renewed).toMatchObject({ id: "u1", name: "Member", picture: "member.png", sessionStamp: token.sessionStamp, signedInAt: token.signedInAt, signInId: SIGN_IN_ID });
  });

  it.each([
    ["회원 행이 없는", liveToken(), null],
    ["90일이 지난", liveToken({ signedInAt: nowSeconds() - SESSION_MAX_LIFETIME_SECONDS - 5 }), member],
    ["상태 값이 없는", liveToken({ sessionStamp: undefined }), member],
  ])("%s 로그인은 200과 null을 돌려주고 cookie를 지운다", async (_label, token, row) => {
    findUnique.mockResolvedValue(row);
    const response = await GET(request(await sessionCookie(token)));

    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
    expect(setCookieValue(response, HTTP_COOKIE)).toBe("");
  });

  it("조회가 실패하면 503과 null을 돌려주고 cookie를 지우지 않는다", async () => {
    quiet();
    dbDown();
    const token = liveToken();
    const response = await GET(request(await sessionCookie(token)));

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("null");
    expect(response.headers.get("cache-control")).toContain("no-store");
    // 받은 cookie는 그대로 전달한다 — 로그인 정보는 그대로이고 표시만 더해졌다.
    const kept = await decode({ token: setCookieValue(response, HTTP_COOKIE), secret: SECRET, salt: HTTP_COOKIE });
    expect(kept).toMatchObject({ id: "u1", sessionStamp: token.sessionStamp, signedInAt: token.signedInAt, signInId: SIGN_IN_ID, checkUnavailable: true });
  });

  it("다음 확인이 성공하면 표시가 사라지고 다시 로그인하지 않아도 된다", async () => {
    quiet();
    dbDown();
    const failed = await GET(request(await sessionCookie(liveToken())));
    const cookie = `${HTTP_COOKIE}=${setCookieValue(failed, HTTP_COOKIE)}`;

    findUnique.mockReset().mockResolvedValue(member);
    const response = await GET(request(cookie));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ user: { id: "u1" } });
    const renewed = await decode({ token: setCookieValue(response, HTTP_COOKIE), secret: SECRET, salt: HTTP_COOKIE });
    expect(renewed).toMatchObject({ id: "u1", signInId: SIGN_IN_ID });
    expect(renewed).not.toHaveProperty("checkUnavailable");

    useRequest(cookie);
    expect((await auth())?.user.id).toBe("u1");
  });

  it("다음 확인에서 값이 다르면 로그인이 끝난다", async () => {
    quiet();
    dbDown();
    const failed = await GET(request(await sessionCookie(liveToken())));
    const cookie = `${HTTP_COOKIE}=${setCookieValue(failed, HTTP_COOKIE)}`;

    findUnique.mockReset().mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    const response = await GET(request(cookie));
    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
    expect(setCookieValue(response, HTTP_COOKIE)).toBe("");
    useRequest(cookie);
    expect(await auth()).toBeNull();
  });

  it("update 중 조회가 실패해도 503과 null이고 cookie와 이름·사진은 그대로다", async () => {
    quiet();
    dbDown();
    const token = liveToken({ name: "Old", picture: "old.png" });
    const { value, cookie } = csrf();
    const response = await POST(request(`${await sessionCookie(token)}; ${cookie}`, { method: "POST", body: JSON.stringify({ csrfToken: value, data: {} }) }));

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("null");
    const kept = await decode({ token: setCookieValue(response, HTTP_COOKIE), secret: SECRET, salt: HTTP_COOKIE });
    expect(kept).toMatchObject({ id: "u1", name: "Old", picture: "old.png", sessionStamp: token.sessionStamp, signInId: SIGN_IN_ID });
  });

  it("session이 아닌 auth 경로의 응답은 바꾸지 않는다", async () => {
    const response = await GET(new NextRequest("http://localhost:3000/api/auth/csrf"));
    expect(response.status).toBe(200);
    expect(typeof (await response.json()).csrfToken).toBe("string");
  });

  it("update도 현재 상태와 다르면 null을 돌려주고 cookie를 지운다", async () => {
    findUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    const { value, cookie } = csrf();
    const response = await POST(request(`${await sessionCookie(liveToken())}; ${cookie}`, { method: "POST", body: JSON.stringify({ csrfToken: value, data: {} }) }));

    expect(await response.json()).toBeNull();
    expect(setCookieValue(response, HTTP_COOKIE)).toBe("");
  });
});

describe("확인하지 못한 요청", () => {
  const visit = async (path: string, cookie: string) => {
    const response = await middleware(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie, "x-forwarded-proto": "http" } }), { params: Promise.resolve({}) });
    if (!(response instanceof Response)) throw new TypeError("Expected a response");
    return response;
  };

  it("middleware가 받는 값에는 표시와 만료 시각만 있고 로그인 정보가 없다", async () => {
    quiet();
    dbDown();
    const token = liveToken();
    const read = authMiddleware((req) => Response.json(req.auth));
    const response = await read(new NextRequest("http://localhost:3000/mypage", { headers: { cookie: await sessionCookie(token), "x-forwarded-proto": "http" } }), { params: Promise.resolve({}) });
    if (!(response instanceof Response)) throw new TypeError("Expected a response");
    const text = await response.text();

    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["checkUnavailable", "expires", "user"]);
    expect(JSON.parse(text)).toMatchObject({ user: null, checkUnavailable: true });
    for (const hidden of ["u1", "a@b.com", "Member", "member.png", "1700000000", token.sessionStamp, SIGN_IN_ID]) expect(text).not.toContain(hidden);
  });

  it("보호 화면은 안내 화면을 보여 주고 cookie를 지우지 않는다", async () => {
    quiet();
    dbDown();
    const response = await visit("/mypage", await sessionCookie(liveToken()));

    expect(response.headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/session-unavailable");
    expect(response.headers.get("location")).toBeNull();
    expect(setCookieValue(response, HTTP_COOKIE)).toBeTruthy();
  });

  it("끝난 로그인은 로그인 화면으로 보내고 cookie를 지운다", async () => {
    findUnique.mockResolvedValue(null);
    const response = await visit("/mypage", await sessionCookie(liveToken()));

    expect(response.headers.get("location")).toBe("http://localhost:3000/login?callbackUrl=%2Fmypage");
    expect(setCookieValue(response, HTTP_COOKIE)).toBe("");
  });

  it("유효한 로그인은 그대로 통과한다", async () => {
    const response = await visit("/mypage", await sessionCookie(liveToken()));
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("이메일 로그인부터 다음 확인까지", () => {
  async function signIn(passwordHash: string) {
    findUnique.mockResolvedValue({ id: "u1", email: "a@b.com", emailVerified: true, ...member, passwordHash });
    const { value, cookie } = csrf();
    const response = await POST(new NextRequest("http://localhost:3000/api/auth/callback/credentials", {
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
