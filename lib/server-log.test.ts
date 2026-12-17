import { afterEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { logServerError, logServerInfo, logServerWarn, safeErrorFields } from "./server-log";

const SECRETS = [
  "owner@potata.example",
  "hunter2-password",
  "postgresql://user:pass@db.example:5432/app",
  "Bearer abcdef0123456789",
];
const SECRET_MESSAGE = `Key (email)=(${SECRETS[0]}) password=${SECRETS[1]} ${SECRETS[2]} ${SECRETS[3]}`;

function printed(spy: ReturnType<typeof vi.spyOn>): string {
  return JSON.stringify(spy.mock.calls);
}

function expectNoSecrets(text: string) {
  for (const secret of SECRETS) expect(text).not.toContain(secret);
  expect(text).not.toContain("Key (email)");
}

afterEach(() => vi.restoreAllMocks());

describe("safeErrorFields", () => {
  it("Error에서는 name만 남기고 message·stack은 남기지 않는다", () => {
    const fields = safeErrorFields(new Error(SECRET_MESSAGE));
    expect(fields).toEqual({ name: "Error" });
    expectNoSecrets(JSON.stringify(fields));
  });

  it("형식이 맞는 code만 남긴다(P-code·errno·숫자로 시작하는 SQLSTATE)", () => {
    for (const code of ["P2002", "ECONNREFUSED", "23505", "57P01", "53300"]) {
      expect(safeErrorFields(Object.assign(new Error("x"), { code })).code).toBe(code);
    }
  });

  it("문장·소문자·너무 긴 code는 버린다", () => {
    for (const code of [SECRET_MESSAGE, "p2002", "A".repeat(40), "", 23505]) {
      expect(safeErrorFields(Object.assign(new Error("x"), { code })).code).toBeUndefined();
    }
  });

  it("원시값·null·plain object 오류를 안전하게 처리한다", () => {
    expect(safeErrorFields(SECRET_MESSAGE)).toEqual({ name: "string" });
    expect(safeErrorFields(null)).toEqual({ name: "null" });
    expect(safeErrorFields(undefined)).toEqual({ name: "undefined" });
    expect(safeErrorFields({ name: SECRET_MESSAGE, message: SECRET_MESSAGE })).toEqual({ name: "object" });
  });

  it("이상한 name은 Error로 바꾼다", () => {
    const error = new Error("x");
    error.name = SECRET_MESSAGE;
    expect(safeErrorFields(error)).toEqual({ name: "Error" });
  });

  it("PrismaClientKnownRequestError의 P-code를 남기고 meta는 남기지 않는다", () => {
    const error = new Prisma.PrismaClientKnownRequestError(SECRET_MESSAGE, {
      code: "P2002",
      clientVersion: "7.10.1",
      meta: { target: ["email"], modelName: SECRET_MESSAGE },
    });
    const fields = safeErrorFields(error);
    expect(fields).toEqual({ name: "PrismaClientKnownRequestError", code: "P2002" });
    expectNoSecrets(JSON.stringify(fields));
  });

  it("PrismaClientInitializationError는 errorCode를 code로 남긴다", () => {
    const error = new Prisma.PrismaClientInitializationError(SECRET_MESSAGE, "7.10.1", "P1001");
    expect(safeErrorFields(error)).toEqual({ name: "PrismaClientInitializationError", code: "P1001" });
  });

  it("P2039 + meta.driverAdapterError에서 SQLSTATE만 dbCode로 남긴다", () => {
    const adapter = Object.assign(new Error(SECRET_MESSAGE), {
      name: "DriverAdapterError",
      cause: {
        kind: "UniqueConstraintViolation",
        originalCode: "23505",
        originalMessage: SECRET_MESSAGE,
        detail: SECRET_MESSAGE,
        hint: SECRET_MESSAGE,
        cause: SECRET_MESSAGE,
      },
    });
    const error = new Prisma.PrismaClientKnownRequestError(SECRET_MESSAGE, {
      code: "P2039",
      clientVersion: "7.10.1",
      meta: { driverAdapterError: adapter, table: "User" },
    });
    const fields = safeErrorFields(error);
    expect(fields).toEqual({ name: "PrismaClientKnownRequestError", code: "P2039", dbCode: "23505", kind: "UniqueConstraintViolation" });
    expectNoSecrets(JSON.stringify(fields));
  });

  it("변환되지 않은 raw DriverAdapterError의 kind·originalCode를 남긴다", () => {
    const error = Object.assign(new Error(SECRET_MESSAGE), {
      name: "DriverAdapterError",
      cause: { kind: "postgres", originalCode: "57P01", originalMessage: SECRET_MESSAGE },
    });
    const fields = safeErrorFields(error);
    expect(fields).toEqual({ name: "DriverAdapterError", dbCode: "57P01", kind: "postgres" });
    expectNoSecrets(JSON.stringify(fields));
  });

  it("originalCode·kind가 없거나 형식이 틀리면 originalMessage로 채우지 않고 비운다", () => {
    const noCode = Object.assign(new Error("x"), { name: "DriverAdapterError", cause: { originalMessage: "ABCDEF" } });
    expect(safeErrorFields(noCode)).toEqual({ name: "DriverAdapterError" });
    const badKind = Object.assign(new Error("x"), {
      name: "DriverAdapterError",
      cause: { kind: `postgres ${SECRETS[0]}`, originalCode: "57P01" },
    });
    expect(safeErrorFields(badKind)).toEqual({ name: "DriverAdapterError", dbCode: "57P01" });
    const partialKind = Object.assign(new Error("x"), { name: "DriverAdapterError", cause: { kind: "postgres1" } });
    expect(safeErrorFields(partialKind)).toEqual({ name: "DriverAdapterError" });
  });

  it("code·name·kind는 길이 한도 경계에서 정확히 자른다", () => {
    const withCode = (code: string) => safeErrorFields(Object.assign(new Error("x"), { code }));
    expect(withCode("A".repeat(32))).toEqual({ name: "Error", code: "A".repeat(32) });
    expect(withCode("A".repeat(33))).toEqual({ name: "Error" });
    const withName = (name: string) => safeErrorFields(Object.assign(new Error("x"), { name }));
    expect(withName("N".repeat(64))).toEqual({ name: "N".repeat(64) });
    expect(withName("N".repeat(65))).toEqual({ name: "Error" });
    const withKind = (kind: string) =>
      safeErrorFields(Object.assign(new Error("x"), { name: "DriverAdapterError", cause: { kind } }));
    expect(withKind("k".repeat(40))).toEqual({ name: "DriverAdapterError", kind: "k".repeat(40) });
    expect(withKind("k".repeat(41))).toEqual({ name: "DriverAdapterError" });
  });

  it("getter가 던지는 오류에서도 실패하지 않는다", () => {
    const error = new Error("x");
    Object.defineProperty(error, "code", { get() { throw new Error(SECRET_MESSAGE); } });
    expect(safeErrorFields(error)).toEqual({ name: "Error" });
  });
});

describe("logServerError / logServerWarn / logServerInfo", () => {
  it("tag와 안전 필드 한 묶음만 출력한다", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logServerError("[orders POST] failed", Object.assign(new Error(SECRET_MESSAGE), { code: "P2034" }));
    expect(spy).toHaveBeenCalledWith("[orders POST] failed", { name: "Error", code: "P2034" });
    expectNoSecrets(printed(spy));
  });

  it("extra는 숫자·boolean·짧은 상수만 남기고 오류 필드를 덮어쓰지 못한다", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    logServerWarn("[x] cleanup", new TypeError("y"), {
      status: 401,
      retried: true,
      stage: "compensation-cleanup",
      note: SECRET_MESSAGE,
      name: "Overridden",
      nan: Number.NaN,
    });
    expect(spy).toHaveBeenCalledWith("[x] cleanup", { status: 401, retried: true, stage: "compensation-cleanup", name: "TypeError" });
    expectNoSecrets(printed(spy));
  });

  it("logServerInfo는 걸러진 extra만 남긴다", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logServerInfo("[orders expiry] done", { processed: 3, released: 2, email: SECRETS[0] });
    expect(spy).toHaveBeenCalledWith("[orders expiry] done", { processed: 3, released: 2 });
  });

  it("route 템플릿은 남기고 이메일·query·공백이 든 값은 버린다", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    logServerInfo("[x]", {
      a: "/api/products/[id]/reviews",
      b: "/(shop)/@modal/[...slug]",
      c: "owner@potata.example",
      d: "/products?token=abc",
      e: "has space",
      f: "a/b@c",
      g: "a@b",
      h: "key=value",
      i: "path?x",
    });
    expect(spy).toHaveBeenCalledWith("[x]", { a: "/api/products/[id]/reviews", b: "/(shop)/@modal/[...slug]" });
  });

  it("extra는 오류에 code가 없어도 name·code·dbCode·kind 자리를 채우지 못한다", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logServerError("[x]", new Error("no code"), { code: "P2002", dbCode: "23505", kind: "Fake", stage: "a" });
    expect(spy).toHaveBeenCalledWith("[x]", { stage: "a", name: "Error" });
  });

  it("상수 tag는 그대로 두고, 이메일·줄바꿈·=·?·지나친 길이가 든 tag는 고정 문구로 바꾼다", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const ok = ["[orders POST] failed", "[health] DB 확인 실패", "Try-On Error:", "[ootd DELETE] Storage 정리 실패(고아 파일 가능):"];
    for (const tag of ok) logServerError(tag, new Error("x"));
    const bad = [`[x] failed for ${SECRETS[0]}`, "[x]\nforged line", "[x] token=abc", "[x] /path?q=1", "[x] " + "a".repeat(200)];
    for (const tag of bad) logServerError(tag, new Error("x"));
    expect(spy.mock.calls.map(([tag]) => tag)).toEqual([...ok, ...bad.map(() => "[server-log] invalid tag")]);
    expectNoSecrets(printed(spy));
  });
});
