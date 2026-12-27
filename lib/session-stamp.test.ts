// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLockedPassword } from "./password";
import { isSameSessionStamp, sessionStamp } from "./session-stamp";

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "unit-test-secret");
  vi.stubEnv("NEXTAUTH_SECRET", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("sessionStamp", () => {
  it("같은 입력은 같은 값이고 64자 hex다", () => {
    expect(sessionStamp("u1", "$2a$10$hash")).toBe(sessionStamp("u1", "$2a$10$hash"));
    expect(sessionStamp("u1", "$2a$10$hash")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("저장된 값이 다르면 다르다", () => {
    expect(sessionStamp("u1", "$2a$10$hash")).not.toBe(sessionStamp("u1", "$2a$10$other"));
  });
  it("회원이 다르면 다르다", () => {
    expect(sessionStamp("u1", "$2a$10$hash")).not.toBe(sessionStamp("u2", "$2a$10$hash"));
  });
  it("잠금 값은 저장할 때마다 다른 값이 된다", () => {
    expect(sessionStamp("u1", createLockedPassword())).not.toBe(sessionStamp("u1", createLockedPassword()));
  });
  it("비밀번호가 없는 회원도 값이 있고, 값이 생기면 달라진다", () => {
    expect(sessionStamp("u1", null)).toMatch(/^[0-9a-f]{64}$/);
    expect(sessionStamp("u1", null)).not.toBe(sessionStamp("u1", "$2a$10$hash"));
  });
  it("입력에 원문을 싣지 않는다", () => {
    expect(sessionStamp("u1", "$2a$10$hash")).not.toContain("hash");
  });
  it("secret이 다르면 다르다", () => {
    const first = sessionStamp("u1", null);
    vi.stubEnv("AUTH_SECRET", "another-secret");
    expect(sessionStamp("u1", null)).not.toBe(first);
  });
  it("AUTH_SECRET이 없으면 NEXTAUTH_SECRET을 쓴다", () => {
    const first = sessionStamp("u1", null);
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "unit-test-secret");
    expect(sessionStamp("u1", null)).toBe(first);
  });
  it("secret이 없으면 오류", () => {
    vi.stubEnv("AUTH_SECRET", "");
    expect(() => sessionStamp("u1", null)).toThrow();
  });
});

describe("isSameSessionStamp", () => {
  it("같은 값만 통과한다", () => {
    const stamp = sessionStamp("u1", null);
    expect(isSameSessionStamp(stamp, stamp)).toBe(true);
    expect(isSameSessionStamp(sessionStamp("u2", null), stamp)).toBe(false);
  });
  it.each([undefined, null, "", "short", 1, {}])("형식이 다른 값은 통과하지 않는다: %j", (value) => {
    expect(isSameSessionStamp(value, sessionStamp("u1", null))).toBe(false);
  });
});
