// @vitest-environment node
import { encode } from "@auth/core/jwt";
import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// next-auth는 mock하지 않는다 — 실제 cookie로 로그인 확인부터 응답까지 본다.
const SECRET = "account-security-route-test-secret";
const { db, tasks, sendChanged, requestHeaders } = vi.hoisted(() => {
  vi.stubEnv("AUTH_SECRET", "account-security-route-test-secret");
  vi.stubEnv("AUTH_URL", undefined);
  vi.stubEnv("NEXTAUTH_URL", undefined);
  vi.stubEnv("AUTH_TRUST_HOST", "true");
  return { db: { findUnique: vi.fn(), updateMany: vi.fn() }, tasks: [] as (() => Promise<unknown>)[], sendChanged: vi.fn(), requestHeaders: { current: new Headers() } };
});
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => Promise<unknown>) => void tasks.push(task) }));
vi.mock("@/lib/email", () => ({ sendPasswordChangedEmail: sendChanged, sendPasswordResetEmail: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: db } }));

import { POST as changePassword } from "@/app/api/users/me/password/route";
import { GET as security } from "@/app/api/users/me/security/route";
import { POST as revoke } from "@/app/api/users/me/sessions/revoke/route";
import { hasPassword } from "@/lib/password";
import { resetRateLimitsForTests } from "@/lib/rate-limit";
import { sessionStamp } from "@/lib/session-stamp";

const PASSWORD = "old-password";
const HASH = bcrypt.hashSync(PASSWORD, 4);
const now = () => Math.floor(Date.now() / 1000);
let member: { id: string; email: string; name: string; avatar: null; emailVerified: boolean; passwordHash: string | null; onboardingCompletedAt: Date | null };

async function signedIn(signInId = "A", { secure = false, googleAuthTime }: { secure?: boolean; googleAuthTime?: number } = {}) {
  const name = `${secure ? "__Secure-" : ""}authjs.session-token`;
  const token = { sub: "u1", id: "u1", email: member.email, name: "Member", sessionStamp: sessionStamp("u1", member.passwordHash), signedInAt: now() - 60, signInId, googleAuthTime };
  return new Headers({ host: "localhost:3000", "x-forwarded-proto": secure ? "https" : "http", cookie: `${name}=${await encode({ token, secret: SECRET, salt: name })}` });
}
function send(route: (req: Request) => Promise<Response>, headers: Headers, body: unknown, type: string | null = "application/json") {
  requestHeaders.current = new Headers(headers);
  const all = new Headers(headers);
  if (type) all.set("content-type", type);
  const payload = typeof body === "string" ? new TextEncoder().encode(body) : new TextEncoder().encode(JSON.stringify(body));
  return route(new Request("http://localhost:3000/api/users/me", { method: "POST", headers: all, body: payload }));
}
function read(headers: Headers) {
  requestHeaders.current = headers;
  return security();
}
const EMAIL = "a@example.test";
const byPassword = { email: EMAIL, method: "password", currentPassword: PASSWORD, newPassword: "new-password" };

beforeEach(() => {
  vi.clearAllMocks();
  tasks.length = 0;
  resetRateLimitsForTests();
  member = { id: "u1", email: "a@example.test", name: "Member", avatar: null, emailVerified: true, passwordHash: HASH, onboardingCompletedAt: new Date() };
  db.findUnique.mockImplementation(async () => ({ ...member }));
  db.updateMany.mockImplementation(async ({ where, data }) => {
    if (where.id !== "u1" || where.passwordHash !== member.passwordHash) return { count: 0 };
    member.passwordHash = data.passwordHash;
    return { count: 1 };
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => vi.unstubAllEnvs());

describe("account security API", () => {
  it.each([false, true])("changes the password and ends the sign-in it came from (secure cookie: %s)", async (secure) => {
    const headers = await signedIn("A", { secure });
    const response = await send(changePassword, headers, byPassword);
    expect([response.status, await response.json()]).toEqual([200, { success: true }]);
    expect(await bcrypt.compare("new-password", member.passwordHash!)).toBe(true);
    expect((await read(headers)).status).toBe(401);
  });

  it("signs out everywhere with the current password, before the profile is completed too", async () => {
    member.onboardingCompletedAt = null;
    const other = await signedIn("B");
    const response = await send(revoke, await signedIn("A"), { email: EMAIL, method: "password", currentPassword: PASSWORD });
    expect(response.status).toBe(200);
    expect(await bcrypt.compare(PASSWORD, member.passwordHash!)).toBe(true);
    expect((await read(other)).status).toBe(401);
    expect((await send(changePassword, await signedIn("C"), byPassword)).status).toBe(200);
  });

  it("turns the password off after a Google confirmation", async () => {
    expect((await send(revoke, await signedIn("A", { googleAuthTime: now() }), { email: EMAIL, method: "google" })).status).toBe(200);
    expect(hasPassword(member.passwordHash)).toBe(false);
  });

  it("describes the account without internal values", async () => {
    const response = await read(await signedIn("A", { googleAuthTime: now() }));
    expect(await response.json()).toEqual({ success: true, data: { email: "a@example.test", hasPassword: true, googleConfirmed: true, googleAvailable: true } });
  });

  it.each(["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", null])("refuses a request sent as %s before reading anything", async (type) => {
    const headers = await signedIn();
    for (const route of [changePassword, revoke]) expect((await send(route, headers, byPassword, type)).status).toBe(400);
    expect(db.findUnique).not.toHaveBeenCalled();
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["null", "null", 400],
    ["an array", "[]", 400],
    ["broken JSON", "{", 400],
    ["another method", { ...byPassword, method: "other" }, 400],
    ["no email", { ...byPassword, email: undefined }, 400],
    ["no current password", { email: EMAIL, method: "password", newPassword: "new-password" }, 400],
    ["a number as the new password", { ...byPassword, newPassword: 12345678 }, 400],
    ["too much data", { ...byPassword, filler: "x".repeat(101 * 1024) }, 413],
  ])("refuses %s", async (_name, body, status) => {
    expect((await send(changePassword, await signedIn(), body)).status).toBe(status);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("checks the sign-in after the whole request has arrived", async () => {
    const headers = await signedIn("A", { googleAuthTime: now() });
    requestHeaders.current = new Headers(headers);
    const all = new Headers(headers);
    all.set("content-type", "application/json");
    const text = new TextEncoder().encode(JSON.stringify({ email: EMAIL, method: "google", newPassword: "new-password" }));
    let finish = () => {};
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(text.slice(0, 5));
        finish = () => { controller.enqueue(text.slice(5)); controller.close(); };
      },
    });
    const slow = changePassword(new Request("http://localhost:3000/api/users/me", { method: "POST", headers: all, body, duplex: "half" } as RequestInit));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const ended = bcrypt.hashSync(PASSWORD, 4);
    member.passwordHash = ended;
    finish();
    expect((await slow).status).toBe(401);
    expect(member.passwordHash).toBe(ended);
  });

  it("refuses when another member is signed in than the one on the screen", async () => {
    for (const route of [changePassword, revoke]) {
      const response = await send(route, await signedIn(), { ...byPassword, email: "b@example.test" });
      expect([response.status, (await response.json()).code]).toEqual([409, "ACCOUNT_CHANGED"]);
    }
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("asks a visitor to sign in", async () => {
    const visitor = new Headers({ host: "localhost:3000", "x-forwarded-proto": "http" });
    expect((await read(visitor)).status).toBe(401);
    for (const route of [changePassword, revoke]) expect((await send(route, visitor, byPassword)).status).toBe(401);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("counts wrong passwords per sign-in", async () => {
    const [a, b] = [await signedIn("A"), await signedIn("B")];
    for (let i = 0; i < 5; i += 1) {
      const response = await send(i % 2 ? revoke : changePassword, a, { ...byPassword, currentPassword: "wrong" });
      expect([response.status, (await response.json()).code]).toEqual([403, "WRONG_PASSWORD"]);
    }
    const limited = await send(changePassword, a, byPassword);
    expect([limited.status, (await limited.json()).code]).toEqual([429, "CONFIRM_LIMIT"]);
    expect((await send(changePassword, b, byPassword)).status).toBe(200);
  });

  it("names each refusal", async () => {
    const stale = await signedIn("A", { googleAuthTime: now() - 301 });
    for (const route of [changePassword, revoke]) {
      const response = await send(route, stale, { email: EMAIL, method: "google", newPassword: "new-password" });
      expect([response.status, (await response.json()).code]).toEqual([403, "GOOGLE_CONFIRM_REQUIRED"]);
    }
    for (const [newPassword, code] of [["short", "PASSWORD_SHORT"], ["x".repeat(73), "PASSWORD_LONG"], [PASSWORD, "PASSWORD_SAME"]]) {
      const response = await send(changePassword, await signedIn(), { ...byPassword, newPassword });
      expect([response.status, (await response.json()).code]).toEqual([400, code]);
    }
    db.updateMany.mockResolvedValue({ count: 0 });
    const changed = await send(changePassword, await signedIn("B"), byPassword);
    expect([changed.status, (await changed.json()).code]).toEqual([409, "ACCOUNT_CHANGED"]);
  });

  it("sends one notice to an administrator who changes their password", async () => {
    const settings = {
      PASSWORD_RESET_ENABLED: "true", RESEND_API_KEY: "re_test", EMAIL_FROM: "Potata <no-reply@example.test>",
      NEXTAUTH_URL: "https://potata.example", ADMIN_EMAILS: member.email,
    };
    const previous = Object.keys(settings).map((name) => [name, process.env[name]] as const);
    try {
      for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
      sendChanged.mockResolvedValueOnce({ success: true });
      expect((await send(changePassword, await signedIn("A", { secure: true }), byPassword)).status).toBe(200);
      expect(tasks).toHaveLength(1);
      await tasks[0]!();
      expect(sendChanged).toHaveBeenCalledExactlyOnceWith(member.email, "https://potata.example/forgot-password");
    } finally {
      for (const [name, value] of previous) vi.stubEnv(name, value);
    }
  });

  it("sends one notice after a password change, only while mail is open", async () => {
    await send(changePassword, await signedIn(), byPassword);
    expect(tasks).toEqual([]);

    for (const [name, value] of [["PASSWORD_RESET_ENABLED", "true"], ["RESEND_API_KEY", "re_test"], ["EMAIL_FROM", "Potata <no-reply@example.test>"], ["NEXTAUTH_URL", "https://potata.example"]]) vi.stubEnv(name, value);
    try {
      sendChanged.mockRejectedValue(new Error("offline"));
      expect((await send(changePassword, await signedIn("B", { secure: true }), { ...byPassword, currentPassword: "wrong" })).status).toBe(403);
      expect((await send(revoke, await signedIn("B", { secure: true }), { ...byPassword, currentPassword: "new-password" })).status).toBe(200);
      expect(tasks).toEqual([]);
      expect((await send(changePassword, await signedIn("B", { secure: true }), { ...byPassword, currentPassword: "new-password", newPassword: "third-password" })).status).toBe(200);
      expect(tasks).toHaveLength(1);
      await tasks[0]!();
      expect(sendChanged).toHaveBeenCalledExactlyOnceWith(EMAIL, "https://potata.example/forgot-password");
      expect(await bcrypt.compare("third-password", member.passwordHash!)).toBe(true);
    } finally {
      vi.stubEnv("PASSWORD_RESET_ENABLED", undefined);
      vi.stubEnv("NEXTAUTH_URL", undefined);
    }
  });

  it("answers 500 and logs only the kind of a storage failure", async () => {
    const failure = Object.assign(new Error("Key (email)=(a@example.test)"), { code: "P1001" });
    db.updateMany.mockRejectedValue(failure);
    const response = await send(changePassword, await signedIn(), byPassword);
    expect([response.status, await response.json()]).toEqual([500, { success: false, error: "서버 오류가 발생했습니다." }]);
    expect(console.error).toHaveBeenCalledWith("[me/password] error:", { name: "Error", code: "P1001" });
  });
});
