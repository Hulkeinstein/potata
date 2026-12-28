// @vitest-environment node
import { encode } from "@auth/core/jwt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readSignInId } from "./sign-in-id";

const SECRET = "sign-in-id-test-secret";
const PLAIN = "authjs.session-token";
const SECURE = `__Secure-${PLAIN}`;
const token = (extra: object = {}) => ({ id: "u1", signInId: "sign-in-1", ...extra });
const seal = (value: object, name = PLAIN, secret = SECRET) => encode({ token: value, secret, salt: name });
const cookies = (...pairs: string[]) => new Headers({ cookie: pairs.join("; ") });

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubEnv("NEXTAUTH_SECRET", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("readSignInId", () => {
  it.each([PLAIN, SECURE])("reads the identifier from %s", async (name) => {
    expect(await readSignInId(cookies("theme=dark", `${name}=${await seal(token(), name)}`), "u1")).toBe("sign-in-1");
  });

  it("joins a cookie that was split into parts", async () => {
    const value = await seal(token({ filler: "x".repeat(6000) }));
    const parts = value.match(/.{1,3900}/g)!;
    expect(parts.length).toBeGreaterThan(1);
    expect(await readSignInId(cookies(...parts.map((part, index) => `${PLAIN}.${index}=${part}`)), "u1")).toBe("sign-in-1");
  });

  it("uses the other secret name when AUTH_SECRET is empty", async () => {
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "older-name");
    expect(await readSignInId(cookies(`${PLAIN}=${await seal(token(), PLAIN, "older-name")}`), "u1")).toBe("sign-in-1");
  });

  it.each([
    ["another member", async () => cookies(`${PLAIN}=${await seal(token({ id: "u2" }))}`)],
    ["no cookie", async () => new Headers()],
    ["a broken cookie", async () => cookies(`${PLAIN}=broken`)],
    ["another secret", async () => cookies(`${PLAIN}=${await seal(token(), PLAIN, "other")}`)],
    ["no identifier", async () => cookies(`${PLAIN}=${await seal({ id: "u1" })}`)],
    ["an empty identifier", async () => cookies(`${PLAIN}=${await seal(token({ signInId: "" }))}`)],
    ["only an Authorization header", async () => new Headers({ authorization: `Bearer ${await seal(token())}` })],
  ])("returns null for %s", async (_name, headers) => {
    expect(await readSignInId(await headers(), "u1")).toBeNull();
  });
});
