// @vitest-environment node
import { CredentialsSignin, JWTSessionError } from "@auth/core/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authLogger } from "./auth-logger";

const output = () => JSON.stringify([vi.mocked(console.error), vi.mocked(console.warn), vi.mocked(console.info), vi.mocked(console.log)].map((method) => method.mock.calls));

beforeEach(() => {
  for (const method of ["error", "warn", "info", "log", "debug"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("authLogger", () => {
  it("원인 오류의 종류와 코드만 남긴다", () => {
    const cause = Object.assign(new Error("Key (email)=(member@example.com)"), { name: "PrismaClientKnownRequestError", code: "P1001" });
    // Auth.js 내부는 원인 오류를 그대로 넘기지만 type 선언에는 문자열만 있다.
    authLogger.error(new JWTSessionError(cause as unknown as string));

    expect(console.error).toHaveBeenCalledExactlyOnceWith("[auth] error:", { authType: "JWTSessionError", name: "PrismaClientKnownRequestError", code: "P1001" });
    expect(output()).not.toContain("member@example.com");
    expect(output()).not.toContain("auth-logger.test");
  });

  it("build가 class 이름을 줄여도 종류가 남는다", () => {
    const error = new CredentialsSignin("member@example.com");
    error.name = "t";
    authLogger.error(error);

    expect(console.error).toHaveBeenCalledExactlyOnceWith("[auth] error:", { authType: "CredentialsSignin", name: "t" });
  });

  it("Auth.js 밖의 오류도 문구 없이 남긴다", () => {
    authLogger.error(new TypeError("member@example.com"));
    expect(console.error).toHaveBeenCalledExactlyOnceWith("[auth] error:", { name: "TypeError" });
  });

  it("경고는 이름만 남기고 debug 내용은 남기지 않는다", () => {
    authLogger.warn("debug-enabled");
    authLogger.debug("token", { email: "member@example.com" });

    expect(console.info).toHaveBeenCalledExactlyOnceWith("[auth] warning:", { warning: "debug-enabled" });
    expect(console.debug).not.toHaveBeenCalled();
    expect(output()).not.toContain("member@example.com");
  });
});
