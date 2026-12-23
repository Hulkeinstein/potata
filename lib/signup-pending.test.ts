// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignupPendingToken, readSignupPendingId } from "./signup-pending";

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "test-secret");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("가입 대기 표식", () => {
  it("만든 표식에서 같은 id를 돌려준다", () => {
    expect(readSignupPendingId(createSignupPendingToken("entry-1"))).toBe("entry-1");
  });

  it("다른 id에 붙인 서명은 받지 않는다", () => {
    const signature = createSignupPendingToken("entry-1").split(".")[1];
    expect(readSignupPendingId(`entry-2.${signature}`)).toBeNull();
  });

  it("서명이 한 글자라도 다르면 받지 않는다", () => {
    const token = createSignupPendingToken("entry-1");
    const last = token.endsWith("0") ? "1" : "0";
    expect(readSignupPendingId(token.slice(0, -1) + last)).toBeNull();
  });

  it.each([undefined, "", "entry-1", "entry-1.", ".", ".abc", "entry-1.short", "entry-1.한글"])("형식이 다르면 받지 않는다: %j", (token) => {
    expect(readSignupPendingId(token)).toBeNull();
  });

  it("비밀값이 바뀌면 이전 표식을 받지 않는다", () => {
    const token = createSignupPendingToken("entry-1");
    vi.stubEnv("AUTH_SECRET", "other-secret");
    expect(readSignupPendingId(token)).toBeNull();
  });

  it("AUTH_SECRET이 없으면 NEXTAUTH_SECRET을 쓰고, 둘 다 없으면 오류를 낸다", () => {
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "fallback-secret");
    expect(readSignupPendingId(createSignupPendingToken("entry-1"))).toBe("entry-1");
    vi.stubEnv("NEXTAUTH_SECRET", "");
    expect(() => createSignupPendingToken("entry-1")).toThrow();
  });
});
