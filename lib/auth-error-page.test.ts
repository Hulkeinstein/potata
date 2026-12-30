// @vitest-environment node
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authLogger } from "./auth-logger";
import { resetRateLimitsForTests } from "./rate-limit";

const { findUnique, upsert } = vi.hoisted(() => ({ findUnique: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique, upsert } } }));

const ORIGIN = "http://localhost:3000";
const AUTH = `${ORIGIN}/api/auth`;
const DENIED = `${ORIGIN}/login/error?error=AccessDenied`;
const JSON_REDIRECT = { "X-Auth-Return-Redirect": "1" };
const ISSUER = "https://accounts.google.com";
const CLIENT_ID = "client.example.test";
const EMAIL = "member@example.test";
const AUTH_SECRET = randomUUID();
const CLIENT_SECRET = randomUUID();
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
let routes: typeof import("@/app/api/auth/[...nextauth]/route");

function googleIdToken() {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", typ: "JWT" });
  const payload = encode({
    iss: ISSUER, aud: CLIENT_ID, sub: "google-test", iat: now, exp: now + 300,
    email: EMAIL, email_verified: true,
  });
  const data = `${header}.${payload}`;
  return `${data}.${sign("sha256", Buffer.from(data), privateKey).toString("base64url")}`;
}

async function googleResponse(input: RequestInfo | URL) {
  const url = input instanceof Request ? input.url : String(input);
  if (url === `${ISSUER}/.well-known/openid-configuration`) {
    return Response.json({
      issuer: ISSUER,
      authorization_endpoint: "https://google.example.test/authorize",
      token_endpoint: "https://google.example.test/token",
      userinfo_endpoint: "https://google.example.test/userinfo",
      code_challenge_methods_supported: ["S256"],
    });
  }
  if (url === "https://google.example.test/token") {
    return Response.json({ token_type: "Bearer", access_token: randomUUID(), id_token: googleIdToken() });
  }
  throw new Error("예상하지 않은 외부 요청입니다.");
}

beforeEach(async () => {
  vi.stubGlobal("fetch", googleResponse);
  vi.stubEnv("AUTH_SECRET", AUTH_SECRET);
  vi.stubEnv("AUTH_URL", undefined);
  vi.stubEnv("NEXTAUTH_URL", undefined);
  vi.stubEnv("AUTH_REDIRECT_PROXY_URL", undefined);
  vi.stubEnv("AUTH_TRUST_HOST", "true");
  vi.stubEnv("AUTH_GOOGLE_ID", CLIENT_ID);
  vi.stubEnv("AUTH_GOOGLE_SECRET", CLIENT_SECRET);
  // 공개 전에는 확인된 이메일도 회원 조회 결과에 따라 거절될 수 있다.
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("LEGAL_DOCS_PRODUCTION_READY", "false");
  resetRateLimitsForTests();
  findUnique.mockReset().mockResolvedValue(null);
  upsert.mockReset();
  routes = await import("@/app/api/auth/[...nextauth]/route");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetRateLimitsForTests();
});

function cookies(response: Response) {
  return response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
}

async function postForm(path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
  const csrf = await routes.GET(new NextRequest(`${AUTH}/csrf`));
  const { csrfToken } = await csrf.json();
  return routes.POST(new NextRequest(`${AUTH}/${path}`, {
    method: "POST",
    headers: { cookie: cookies(csrf), "Content-Type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams({ csrfToken, ...fields }),
  }));
}

async function googleCallback(failure: Error | null, headers: Record<string, string> = {}) {
  if (failure) findUnique.mockRejectedValueOnce(failure);
  // 실제 로그인 시작 응답의 PKCE 쿠키가 있어야 회원 확인까지 도달한다.
  const start = await postForm("signin/google", {});
  expect(start.headers.get("location")).toContain("https://google.example.test/authorize?");
  const logged = vi.spyOn(authLogger, "error");
  const response = await routes.GET(new NextRequest(`${AUTH}/callback/google?code=test-code`, {
    headers: { cookie: cookies(start), ...headers },
  }));
  expect(findUnique).toHaveBeenCalledExactlyOnceWith({
    where: { email: EMAIL },
    select: { onboardingCompletedAt: true, email: true, emailVerified: true },
  });
  expect(upsert).not.toHaveBeenCalled();
  // 두 경우의 이동 주소가 같아서 원래 예외가 전달됐는지도 확인한다.
  expect(logged).toHaveBeenCalledOnce();
  const [error] = logged.mock.calls[0];
  expect(error).toMatchObject({ type: "AccessDenied" });
  expect(error.cause).toEqual(failure ? { err: failure } : undefined);
  return response;
}

function redirectUrl(response: Response) {
  expect(response.status).toBeGreaterThanOrEqual(300);
  expect(response.status).toBeLessThan(400);
  const location = response.headers.get("location");
  if (!location) throw new Error("이동 주소가 없습니다.");
  return new URL(location, ORIGIN);
}

describe("로그인 오류 경로", () => {
  it("Google 회원 조회 결과가 없으면 로그인을 거절하고 안내 화면으로 보낸다", async () => {
    expect(redirectUrl(await googleCallback(null)).href).toBe(DENIED);
  });

  it("Google 회원 조회 중 일반 예외가 나도 같은 주소로 보낸다", async () => {
    expect(redirectUrl(await googleCallback(new Error("조회 실패"))).href).toBe(DENIED);
  });

  it.each(["", "?error=Verification"])("오류 경로를 직접 열어도 안내 화면으로 보낸다 (%s)", async (query) => {
    const response = await routes.GET(new NextRequest(`${AUTH}/error${query}`));
    expect(redirectUrl(response).pathname).toBe("/login/error");
  });

  it("Google 거절의 JSON 응답에도 같은 주소를 담는다", async () => {
    const response = await googleCallback(null, JSON_REDIRECT);
    expect((await response.json()).url).toBe(DENIED);
  });

  it("이메일 로그인 실패의 JSON 응답은 로그인 화면과 기존 오류를 유지한다", async () => {
    const response = await postForm("callback/credentials", { email: EMAIL, password: randomUUID() }, JSON_REDIRECT);
    const url = new URL((await response.json()).url);
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("error")).toBe("CredentialsSignin");
  });
});
