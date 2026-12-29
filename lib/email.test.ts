import { render } from "@react-email/render";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { resendConstructor, resendSend } = vi.hoisted(() => ({
  resendConstructor: vi.fn(),
  resendSend: vi.fn(),
}));

vi.mock("resend", () => ({
  Resend: resendConstructor,
}));

vi.mock("@react-email/render", () => ({
  render: vi.fn().mockResolvedValue("<p>verification</p>"),
}));

import { sendPasswordChangedEmail, sendPasswordResetEmail, sendVerificationEmail } from "./email";

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("sendVerificationEmail", () => {
  it("외부 발송 없이 성공한다 when development preview mode", async () => {
    // Given
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("EMAIL_DELIVERY_MODE", "preview");
    vi.stubEnv("RESEND_API_KEY", "");

    // When
    const result = await sendVerificationEmail("local@example.com", "123456");

    // Then
    expect(result).toEqual({ success: true, messageId: "local-preview" });
    expect(resendConstructor).not.toHaveBeenCalled();
  });

  it("preview 설정을 거부한다 when production", async () => {
    // Given
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_DELIVERY_MODE", "preview");
    vi.stubEnv("RESEND_API_KEY", "");

    // When
    const result = await sendVerificationEmail("user@example.com", "123456");

    // Then
    expect(result.success).toBe(false);
    expect(resendConstructor).not.toHaveBeenCalled();
  });

  it("발송 설정 오류를 반환한다 when production EMAIL_FROM missing", async () => {
    // Given
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_DELIVERY_MODE", "");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "");

    // When
    const result = await sendVerificationEmail("user@example.com", "123456");

    // Then
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.code).toBe("EMAIL_FROM_MISSING");
    expect(resendConstructor).not.toHaveBeenCalled();
  });

  it("Resend 오류 문장(소유자 이메일 포함)은 결과·로그에 싣지 않고 사유 코드와 statusCode만 남긴다", async () => {
    // Given
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_DELIVERY_MODE", "");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "Potata <verify@example.com>");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    resendSend.mockResolvedValue({
      data: null,
      error: { name: "validation_error", statusCode: 403, message: "You can only send testing emails to owner@potata.example" },
    });
    resendConstructor.mockImplementation(function MockResend() {
      return { emails: { send: resendSend } };
    });

    // When
    const result = await sendVerificationEmail("user@example.com", "123456");

    // Then
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.code).toBe("RESEND_VALIDATION_ERROR");
      expect(result.error.message).not.toContain("owner@potata.example");
    }
    expect(consoleError).toHaveBeenCalledWith("[Email Sending Error]", {
      name: "EmailDeliveryError",
      code: "RESEND_VALIDATION_ERROR",
      statusCode: 403,
    });
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("owner@potata.example");
    consoleError.mockRestore();
  });

  it.each([
    ["daily_quota_exceeded", "RESEND_DAILY_QUOTA_EXCEEDED"],
    // "RESEND_" + 이름이 로그 code 한도(32자)를 넘으면 code가 조용히 빠지지 않도록 RESEND_ERROR로 묶는다
    ["concurrent_idempotent_requests", "RESEND_ERROR"],
  ])("Resend 오류 이름 %s는 로그에 남는 사유 코드 %s가 된다", async (name, code) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_DELIVERY_MODE", "");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "Potata <verify@example.com>");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    resendSend.mockResolvedValue({ data: null, error: { name, statusCode: 429, message: "limit" } });
    resendConstructor.mockImplementation(function MockResend() {
      return { emails: { send: resendSend } };
    });

    const result = await sendVerificationEmail("user@example.com", "123456");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.code).toBe(code);
    expect(consoleError).toHaveBeenCalledWith("[Email Sending Error]", { name: "EmailDeliveryError", code, statusCode: 429 });
    consoleError.mockRestore();
  });

  it("발송 예외는 EMAIL_EXCEPTION 사유로 돌려주고 예외 message를 남기지 않는다", async () => {
    // Given
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_DELIVERY_MODE", "");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "Potata <verify@example.com>");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    resendSend.mockRejectedValue(new Error("connect failed for owner@potata.example"));
    resendConstructor.mockImplementation(function MockResend() {
      return { emails: { send: resendSend } };
    });

    // When
    const result = await sendVerificationEmail("user@example.com", "123456");

    // Then
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.code).toBe("EMAIL_EXCEPTION");
    expect(consoleError).toHaveBeenCalledWith("[Email Exception]", { name: "Error" });
    consoleError.mockRestore();
  });

  it("인증된 발신 주소로 발송한다 when production EMAIL_FROM configured", async () => {
    // Given
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_DELIVERY_MODE", "");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "Potata <verify@example.com>");
    resendSend.mockResolvedValue({ data: { id: "message-1" }, error: null });
    resendConstructor.mockImplementation(function MockResend() {
      return {
      emails: { send: resendSend },
      };
    });

    // When
    const result = await sendVerificationEmail("user@example.com", "123456");

    // Then
    expect(result).toEqual({ success: true, messageId: "message-1" });
    expect(resendSend).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Potata <verify@example.com>",
        to: ["user@example.com"],
      })
    );
  });
});

const LINK = "https://potata.example/reset-password#token=secret-token";
const recoveryLink = "https://accounts.example.test/forgot-password";

describe.each([
  ["reset link", sendPasswordResetEmail, LINK, "비밀번호 재설정", "새 비밀번호 정하기"],
  ["change notice", sendPasswordChangedEmail, recoveryLink, "비밀번호가 바뀌었습니다", "모든 기기에서 로그아웃"],
] as const)("password mail: %s", (_name, sendMail, url, subject, body) => {
  const EMAIL = "user@example.com";
  const logged = () => JSON.stringify(vi.mocked(console.error).mock.calls);

  beforeEach(async () => {
    // React와 서버 렌더러가 같은 모드로 로드되도록 발송 환경을 바꾸기 전에 불러온다.
    await import("react-dom/server");
    const actual = await vi.importActual<typeof import("@react-email/render")>("@react-email/render");
    const previous = vi.mocked(render).getMockImplementation()!;
    vi.mocked(render).mockImplementation(actual.render);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_DELIVERY_MODE", "");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("EMAIL_FROM", "Potata <verify@example.com>");
    vi.spyOn(console, "error").mockImplementation(() => {});
    resendConstructor.mockImplementation(function MockResend() {
      return { emails: { send: resendSend } };
    });
    return () => { vi.mocked(render).mockImplementation(previous); };
  });

  it("is sent to this member only, without the link in the subject", async () => {
    resendSend.mockResolvedValue({ data: { id: "message-1" }, error: null });
    expect(await sendMail(EMAIL, url)).toEqual({ success: true, messageId: "message-1" });
    expect(resendSend).toHaveBeenCalledOnce();
    const mail = resendSend.mock.calls[0]![0];
    expect(mail).toMatchObject({ from: "Potata <verify@example.com>", to: [EMAIL] });
    expect(mail.subject).not.toMatch(/token|https?:/);
    expect(mail.subject).toContain(subject);
    const html = new DOMParser().parseFromString(mail.html, "text/html");
    expect(html.body.textContent).toContain(body);
    const links = html.querySelectorAll("a, [href]");
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link.getAttribute("href")).toBe(url);
  });

  it("is not sent without a sender address", async () => {
    vi.stubEnv("EMAIL_FROM", "");
    expect(await sendMail(EMAIL, LINK)).toMatchObject({ success: false, error: { code: "EMAIL_FROM_MISSING" } });
    expect(resendConstructor).not.toHaveBeenCalled();
  });

  it("reports a failure without writing the address, the link or the reason text to the log", async () => {
    resendSend.mockResolvedValue({ data: null, error: { name: "validation_error", statusCode: 403, message: `${EMAIL} ${LINK}` } });
    expect(await sendMail(EMAIL, LINK)).toMatchObject({ success: false, error: { code: "RESEND_VALIDATION_ERROR" } });
    resendSend.mockRejectedValue(new Error(`${EMAIL} ${LINK}`));
    expect(await sendMail(EMAIL, LINK)).toMatchObject({ success: false, error: { code: "EMAIL_EXCEPTION" } });
    expect(console.error).toHaveBeenCalledTimes(2);
    expect(logged()).not.toMatch(/user@example|token/);
  });
});
