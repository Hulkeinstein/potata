// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { codeFindFirst, codeUpdateMany, codeDeleteMany, userUpdateMany, userFindUnique, legalReady } = vi.hoisted(() => ({
  codeFindFirst: vi.fn(),
  codeUpdateMany: vi.fn(),
  codeDeleteMany: vi.fn(),
  userUpdateMany: vi.fn(),
  userFindUnique: vi.fn(),
  legalReady: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  const client = {
    verificationCode: { findFirst: codeFindFirst, updateMany: codeUpdateMany, deleteMany: codeDeleteMany },
    $queryRaw: async () => [{ id: "u1" }],
    userConsent: { findMany: async () => [] },
    user: { findUnique: userFindUnique, updateMany: userUpdateMany, findUniqueOrThrow: userFindUnique },
  };
  return { prisma: { ...client, $transaction: async (run: (tx: typeof client) => unknown) => run(client) } };
});
vi.mock("@/lib/onboarding", () => ({ isLegalSignupReady: legalReady }));

import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { createSignupPendingToken, SIGNUP_PENDING_COOKIE } from "@/lib/signup-pending";
import { POST } from "./route";

const EMAIL = "member@example.com";
const CODE = "12345678";

function verifyRequest({ email = EMAIL, code = CODE, token = createSignupPendingToken("entry-1") as string | null } = {}) {
  return new NextRequest("http://localhost/api/auth/verify", {
    method: "POST",
    body: JSON.stringify({ email, code }),
    headers: token === null ? {} : { cookie: `${SIGNUP_PENDING_COOKIE}=${token}` },
  });
}

/** 실제 DB처럼 id와 email이 모두 맞을 때만 기록을 돌려준다. */
function storeEntry(overrides: Record<string, unknown> = {}) {
  const entry = { id: "entry-1", email: EMAIL, name: "New member", passwordHash: "$2a$10$entry", code: CODE, attempts: 0, expiresAt: new Date(Date.now() + 60_000), createdAt: new Date(), ...overrides };
  codeFindFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
    Object.entries(where).every(([key, value]) => entry[key as keyof typeof entry] === value) ? entry : null);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AUTH_SECRET", "test-secret");
  vi.spyOn(console, "log").mockImplementation(() => {});
  resetRateLimitsForTests();
  legalReady.mockReturnValue(true);
  storeEntry();
  codeUpdateMany.mockResolvedValue({ count: 1 });
  codeDeleteMany.mockResolvedValue({ count: 1 });
  userUpdateMany.mockResolvedValue({ count: 1 });
  userFindUnique.mockResolvedValue({ id: "u1", email: EMAIL, name: "New member", avatar: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("verify route", () => {
  it("대기 기록의 비밀번호로 미인증 계정을 확정하고 표식을 지운다", async () => {
    const response = await POST(verifyRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, user: { id: "u1", email: EMAIL } });
    expect(userUpdateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: "u1", email: EMAIL, emailVerified: false },
      data: { name: "New member", passwordHash: "$2a$10$entry", emailVerified: true },
    });
    expect(codeDeleteMany).toHaveBeenCalledExactlyOnceWith({ where: { email: EMAIL } });
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${SIGNUP_PENDING_COOKIE}=;`);
    expect(cookie).toContain("Path=/api/auth");
    expect(cookie).toContain("Max-Age=0");
  });

  it("확인 횟수를 먼저 쓰고 나서 번호를 비교한다", async () => {
    const response = await POST(verifyRequest({ code: "87654321" }));

    expect(response.status).toBe(400);
    expect(codeUpdateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: "entry-1", attempts: { lt: 5 }, expiresAt: { gt: expect.any(Date) } },
      data: { attempts: { increment: 1 } },
    });
    expect(userFindUnique).not.toHaveBeenCalled();
    expect(userUpdateMany).not.toHaveBeenCalled();
  });

  it("횟수 차감 전에 대기 기록이 지워지면 인증 요청 없음으로 돌려준다", async () => {
    codeUpdateMany.mockImplementationOnce(async () => {
      codeFindFirst.mockResolvedValueOnce(null);
      return { count: 0 };
    });
    const response = await POST(verifyRequest());
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ success: false, error: "인증 요청을 찾을 수 없습니다. 다시 회원가입을 시도해주세요." });
    expect(userUpdateMany).not.toHaveBeenCalled();
  });

  it.each([["맞는 번호", CODE], ["다른 번호", "87654321"]])("확인 횟수를 다 쓰면 %s도 429", async (_label, code) => {
    codeUpdateMany.mockResolvedValue({ count: 0 });

    const response = await POST(verifyRequest({ code }));

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ tooManyAttempts: true });
    expect(userUpdateMany).not.toHaveBeenCalled();
    expect(codeDeleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["표식이 없음", { token: null }],
    ["서명이 다름", { token: `entry-1.${"0".repeat(64)}` }],
    ["다른 기록의 표식", { token: "other" }],
    ["이메일이 다름", { email: "other@example.com" }],
  ])("%s → 404이고 확인 횟수를 쓰지 않는다", async (_label, options) => {
    const token = "token" in options && options.token === "other" ? createSignupPendingToken("entry-2") : undefined;
    const response = await POST(verifyRequest(token ? { token } : options));

    expect(response.status).toBe(404);
    expect(codeUpdateMany).not.toHaveBeenCalled();
    expect(userUpdateMany).not.toHaveBeenCalled();
  });

  it("만료되면 410이고 재발송할 수 있게 기록을 남긴다", async () => {
    storeEntry({ expiresAt: new Date(Date.now() - 1) });

    const response = await POST(verifyRequest());

    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ expired: true });
    expect(codeUpdateMany).not.toHaveBeenCalled();
    expect(codeDeleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["확인 횟수를 다 씀", { attempts: 5 }],
    ["가입한 지 1시간이 지남", { createdAt: new Date(Date.now() - 61 * 60_000) }],
  ])("만료됐고 재발송할 수 없으면(%s) 404로 다시 가입하도록 안내한다", async (_label, overrides) => {
    storeEntry({ expiresAt: new Date(Date.now() - 1), ...overrides });

    const response = await POST(verifyRequest());

    expect(response.status).toBe(404);
    expect(await response.json()).not.toHaveProperty("expired");
  });

  it.each(["회원 없음", "이메일 변경", "대기 기록 삭제"])("확정 전에 %s이면 기존 404 안내를 보낸다", async (reason) => {
    if (reason === "회원 없음") userFindUnique.mockResolvedValueOnce(null);
    if (reason === "이메일 변경") userFindUnique.mockResolvedValueOnce({ id: "u1" }).mockResolvedValueOnce({ email: "other@example.com" });
    if (reason === "대기 기록 삭제") codeUpdateMany.mockImplementationOnce(async () => {
      codeFindFirst.mockResolvedValueOnce(null);
      return { count: 1 };
    });

    const response = await POST(verifyRequest());
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ success: false, error: "인증 요청을 찾을 수 없습니다. 다시 회원가입을 시도해주세요." });
    expect(userUpdateMany).not.toHaveBeenCalled();
    expect(codeDeleteMany).not.toHaveBeenCalled();
  });

  it("이미 인증된 계정이면 409이고 아무것도 지우지 않는다", async () => {
    userUpdateMany.mockResolvedValue({ count: 0 });

    const response = await POST(verifyRequest());

    expect(response.status).toBe(409);
    expect(codeDeleteMany).not.toHaveBeenCalled();
  });

  it("가입이 닫혀 있으면 503이고 DB를 부르지 않는다", async () => {
    legalReady.mockReturnValue(false);

    const response = await POST(verifyRequest());

    expect(response.status).toBe(503);
    expect(codeFindFirst).not.toHaveBeenCalled();
    expect(codeUpdateMany).not.toHaveBeenCalled();
  });

  it("같은 발신지(IP)에서 10분에 60회를 넘으면 429", async () => {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      expect((await POST(verifyRequest({ token: null }))).status).toBe(404);
    }

    const response = await POST(verifyRequest());

    expect(response.status).toBe(429);
    expect(await response.json()).not.toHaveProperty("tooManyAttempts");
    expect(codeUpdateMany).not.toHaveBeenCalled();
  });

  it("내부 오류는 500 공통 문구로만 응답한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    codeFindFirst.mockRejectedValue(new Error("Can't reach database server at `db.internal:5432`"));

    const response = await POST(verifyRequest());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: "서버 오류가 발생했습니다." });
  });
});
