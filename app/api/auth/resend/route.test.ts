// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { userFindUnique, codeFindFirst, codeUpdateMany, sendEmail, legalReady } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  codeFindFirst: vi.fn(),
  codeUpdateMany: vi.fn(),
  sendEmail: vi.fn(),
  legalReady: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: userFindUnique },
    verificationCode: { findFirst: codeFindFirst, updateMany: codeUpdateMany },
  },
}));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: sendEmail }));
vi.mock("@/lib/onboarding", () => ({ isLegalSignupReady: legalReady }));

import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { createSignupPendingToken, SIGNUP_PENDING_COOKIE } from "@/lib/signup-pending";
import { POST } from "./route";

const EMAIL = "pending@example.com";
const MINUTE = 60_000;

function resendRequest(email = EMAIL, token: string | null = createSignupPendingToken("entry-1")) {
  return new NextRequest("http://localhost/api/auth/resend", {
    method: "POST",
    body: JSON.stringify({ email }),
    headers: token === null ? {} : { cookie: `${SIGNUP_PENDING_COOKIE}=${token}` },
  });
}

/** 실제 DB처럼 조건이 모두 맞을 때만 기록을 돌려준다. */
function storeEntry(overrides: Record<string, unknown> = {}) {
  const entry = { id: "entry-1", email: EMAIL, name: "New member", passwordHash: "$2a$10$fromEntry", attempts: 2, expiresAt: new Date(Date.now() + MINUTE), createdAt: new Date(), ...overrides };
  codeFindFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
    Object.entries(where).every(([key, value]) => entry[key as keyof typeof entry] === value) ? entry : null);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AUTH_SECRET", "test-secret");
  resetRateLimitsForTests();
  legalReady.mockReturnValue(true);
  userFindUnique.mockResolvedValue({ name: "New member", emailVerified: false });
  storeEntry();
  codeUpdateMany.mockResolvedValue({ count: 1 });
  sendEmail.mockResolvedValue({ success: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resend route", () => {
  it("같은 대기 기록의 번호와 유효 시간만 바꾼다", async () => {
    const response = await POST(resendRequest());

    expect(response.status).toBe(200);
    expect(codeUpdateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: "entry-1", attempts: { lt: 5 } },
      data: { code: expect.stringMatching(/^\d{8}$/), expiresAt: expect.any(Date) },
    });
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(EMAIL, "New member", codeUpdateMany.mock.calls[0][0].data.code);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it.each([
    ["번호가 만료됐지만 가입한 지 1시간 이내", 59, 200],
    ["가입한 지 1시간 초과", 61, 404],
  ])("%s이면 %i분 → %i", async (_label, minutes, status) => {
    storeEntry({ createdAt: new Date(Date.now() - minutes * MINUTE), expiresAt: new Date(Date.now() - MINUTE) });

    expect((await POST(resendRequest())).status).toBe(status);
    expect(sendEmail).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });

  it("확인 횟수를 다 썼으면 429이고 메일을 보내지 않는다", async () => {
    storeEntry({ attempts: 5 });

    const response = await POST(resendRequest());

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ tooManyAttempts: true });
    expect(codeUpdateMany).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("조회 뒤에 확인 횟수를 다 쓴 경우에도 429이고 메일을 보내지 않는다", async () => {
    codeUpdateMany.mockResolvedValue({ count: 0 });

    const response = await POST(resendRequest());

    expect(response.status).toBe(429);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["표식이 없음", EMAIL, null],
    ["서명이 다름", EMAIL, `entry-1.${"0".repeat(64)}`],
    ["이메일이 다름", "other@example.com", undefined],
  ])("%s → 404", async (_label, email, token) => {
    expect((await POST(resendRequest(email, token))).status).toBe(404);
    expect(codeUpdateMany).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("표식 없는 요청은 그 주소의 재발송 횟수를 쓰지 않는다", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await POST(resendRequest(EMAIL, null))).status).toBe(404);
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await POST(resendRequest())).status).toBe(200);
    }
  });

  it("같은 주소로 반복 재발송하면 429로 막는다", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await POST(resendRequest())).status).toBe(200);
    }

    const blocked = await POST(resendRequest());

    expect(blocked.status).toBe(429);
    expect(await blocked.json()).not.toHaveProperty("tooManyAttempts");
    expect(sendEmail).toHaveBeenCalledTimes(3);
  });

  it("같은 발신지(IP)에서 주소를 바꿔 가며 재발송해도 20회를 넘으면 429로 막는다", async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const email = `pending${attempt}@example.com`;
      storeEntry({ email });
      expect((await POST(resendRequest(email))).status).toBe(200);
    }
    storeEntry({ email: "pending20@example.com" });

    const blocked = await POST(resendRequest("pending20@example.com"));

    expect(blocked.status).toBe(429);
    expect(sendEmail).toHaveBeenCalledTimes(20);
  });

  it("가입이 닫혀 있으면 503이고 DB를 부르지 않는다", async () => {
    legalReady.mockReturnValue(false);

    expect((await POST(resendRequest())).status).toBe(503);
    expect(codeFindFirst).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("메일 발송 실패 원문(설정 힌트·운영자 이메일)은 응답에 싣지 않고 서버 로그에 남긴다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmail.mockResolvedValue({ success: false, error: Object.assign(new Error("RESEND_API_KEY_MISSING owner@potata.example"), { name: "EmailDeliveryError", code: "RESEND_API_KEY_MISSING" }) });

    const response = await POST(resendRequest());
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).not.toContain("RESEND_API_KEY");
    expect(text).not.toContain("owner@potata.example");
    expect(consoleError).toHaveBeenCalledWith("[resend] Failed to send email:", { name: "EmailDeliveryError", code: "RESEND_API_KEY_MISSING" });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("owner@potata.example");
    consoleError.mockRestore();
  });

  it.each([["계정이 없음", null], ["이미 인증된 계정", { name: "done", emailVerified: true }]])("%s → 404", async (_label, user) => {
    userFindUnique.mockResolvedValue(user);

    expect((await POST(resendRequest())).status).toBe(404);
    expect(codeUpdateMany).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
