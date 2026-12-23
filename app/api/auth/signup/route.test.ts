// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { NextRequest } from "next/server";

const { userFindUnique, userUpsert, codeDeleteMany, codeCreate, transaction, sendEmail } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpsert: vi.fn(),
  codeDeleteMany: vi.fn(),
  codeCreate: vi.fn(),
  transaction: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: userFindUnique, upsert: userUpsert },
    verificationCode: { deleteMany: codeDeleteMany, create: codeCreate },
    $transaction: transaction,
  },
}));
vi.mock("@/lib/email", () => ({ sendVerificationEmail: sendEmail }));
vi.mock("@/lib/onboarding", () => ({ isLegalSignupReady: () => true }));
vi.mock("bcryptjs", () => ({ default: { hash: vi.fn(async () => "$2a$10$hashed") } }));

import { POST } from "./route";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { createSignupPendingToken, SIGNUP_PENDING_COOKIE } from "@/lib/signup-pending";

function signupRequest(email = "victim@example.com", password = "attacker-password") {
  return new Request("http://localhost/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  }) as unknown as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimitsForTests();
  userFindUnique.mockResolvedValue(null);
  vi.stubEnv("AUTH_SECRET", "test-secret");
  transaction.mockResolvedValue([{}, { count: 0 }, { id: "entry-1" }]);
  sendEmail.mockResolvedValue({ success: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("signup route", () => {
  it("인증 대기 기록에만 비밀번호를 저장하고 계정에는 저장하지 않는다", async () => {
    // 계정에 미인증 비밀번호가 남으면, 그 이메일 주인이 Google로 로그인해 인증되는 순간 탈취된다.
    const response = await POST(signupRequest());

    expect(response.status).toBe(200);
    const upsertArg = userUpsert.mock.calls[0][0];
    expect(upsertArg.update).not.toHaveProperty("passwordHash");
    expect(upsertArg.create).not.toHaveProperty("passwordHash");
    expect(codeCreate.mock.calls[0][0].data.passwordHash).toBe("$2a$10$hashed");
  });

  it("가입을 시작한 브라우저에 대기 표식을 준다", async () => {
    const response = await POST(signupRequest());

    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${SIGNUP_PENDING_COOKIE}=${createSignupPendingToken("entry-1")}`);
    expect(cookie).toContain("Path=/api/auth");
    expect(cookie).toContain("Max-Age=4200");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).not.toMatch(/Secure/i);
    expect(await response.text()).not.toContain("entry-1");
  });

  it("production에서는 표식을 HTTPS로만 보낸다", async () => {
    vi.stubEnv("NODE_ENV", "production");

    expect((await POST(signupRequest())).headers.get("set-cookie")).toMatch(/Secure/i);
  });

  it("기존 계정은 바꾸지 않고, 유효한 다른 대기 기록도 남긴다", async () => {
    const before = Date.now();

    await POST(signupRequest());

    expect(userUpsert.mock.calls[0][0].update).toEqual({});
    expect(userUpsert.mock.calls[0][0].create.name).toBe("New member");
    expect(codeCreate.mock.calls[0][0].data.name).toBe("New member");
    const { where } = codeDeleteMany.mock.calls[0][0];
    expect(Object.keys(where)).toEqual(["expiresAt"]);
    expect(where.expiresAt.lt.getTime()).toBeGreaterThanOrEqual(before - 60 * 60 * 1000);
    expect(where.expiresAt.lt.getTime()).toBeLessThanOrEqual(Date.now() - 60 * 60 * 1000);
  });

  it("같은 주소로 반복 요청하면 429로 막는다(인증메일 폭탄 방지)", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await POST(signupRequest())).status).toBe(200);
    }

    const blocked = await POST(signupRequest());

    expect(blocked.status).toBe(429);
    expect(sendEmail).toHaveBeenCalledTimes(5);
  });

  it("같은 발신지(IP)에서 주소를 바꿔 가며 보내도 20회를 넘으면 429로 막는다", async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect((await POST(signupRequest(`user${attempt}@example.com`))).status).toBe(200);
    }

    const blocked = await POST(signupRequest("user20@example.com"));

    expect(blocked.status).toBe(429);
    expect(sendEmail).toHaveBeenCalledTimes(20);
  });

  it("메일 발송 실패 원문(설정 힌트·운영자 이메일)은 응답에 싣지 않는다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmail.mockResolvedValue({ success: false, error: Object.assign(new Error("RESEND_API_KEY_MISSING owner@potata.example"), { name: "EmailDeliveryError", code: "RESEND_API_KEY_MISSING" }) });

    const response = await POST(signupRequest());
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(JSON.parse(text)).toEqual({ success: false, error: "이메일 발송에 실패했습니다. 잠시 후 다시 시도해주세요." });
    expect(text).not.toContain("RESEND_API_KEY");
    expect(text).not.toContain("owner@potata.example");
    expect(consoleError).toHaveBeenCalledWith("[signup] Failed to send email:", { name: "EmailDeliveryError", code: "RESEND_API_KEY_MISSING" });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("owner@potata.example");
    consoleError.mockRestore();
  });

  it("내부 오류는 익명 요청자에게 500 공통 문구로만 응답한다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    userFindUnique.mockRejectedValue(new Error("Can't reach database server at `db.internal:5432`"));

    const response = await POST(signupRequest());
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toEqual({ success: false, error: "서버 오류가 발생했습니다." });
    expect(text).not.toContain("db.internal");
    consoleError.mockRestore();
  });

  it("이미 인증된 이메일이면 409로 막고 아무것도 쓰지 않는다", async () => {
    userFindUnique.mockResolvedValue({ id: "u1", emailVerified: true });

    const response = await POST(signupRequest());

    expect(response.status).toBe(409);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(userUpsert).not.toHaveBeenCalled();
    expect(codeCreate).not.toHaveBeenCalled();
  });
});
