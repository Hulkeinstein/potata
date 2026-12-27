import { describe, expect, it } from "vitest";
import { isSessionCheckUnavailable, isSessionCheckUnavailableError, SessionCheckUnavailableError, unavailableSession } from "./session-check";

describe("isSessionCheckUnavailable", () => {
  it("로그인되지 않은 값(null)과 회원이 있는 session은 해당하지 않는다", () => {
    expect(isSessionCheckUnavailable(null)).toBe(false);
    expect(isSessionCheckUnavailable(undefined)).toBe(false);
    expect(isSessionCheckUnavailable({ user: { id: "u1" }, expires: "2030-01-01T00:00:00.000Z" })).toBe(false);
  });

  it("표시가 있으면 user가 실려 있어도 해당한다", () => {
    expect(isSessionCheckUnavailable(unavailableSession("2030-01-01T00:00:00.000Z"))).toBe(true);
    expect(isSessionCheckUnavailable({ user: { id: "u1" }, checkUnavailable: true })).toBe(true);
  });

  it("user가 없는 객체는 표시가 없어도 해당한다", () => {
    expect(isSessionCheckUnavailable({ expires: "2030-01-01T00:00:00.000Z" })).toBe(true);
    expect(isSessionCheckUnavailable({ user: null })).toBe(true);
    expect(isSessionCheckUnavailable({ message: "There was a problem with the server configuration." })).toBe(true);
  });
});

describe("unavailableSession", () => {
  it("만료 시각과 표시만 싣는다", () => {
    expect(unavailableSession("2030-01-01T00:00:00.000Z")).toEqual({ user: null, expires: "2030-01-01T00:00:00.000Z", checkUnavailable: true });
  });
});

describe("isSessionCheckUnavailableError", () => {
  it("이름으로 알아보고 다른 오류와 구분한다", () => {
    expect(isSessionCheckUnavailableError(new SessionCheckUnavailableError())).toBe(true);
    expect(isSessionCheckUnavailableError(new Error("Sign-in state could not be checked"))).toBe(false);
    expect(isSessionCheckUnavailableError("SessionCheckUnavailableError")).toBe(false);
  });
});
