// @vitest-environment node
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, tasks, sendReset, sendChanged } = vi.hoisted(() => ({
  db: { findUnique: vi.fn(), updateMany: vi.fn() },
  tasks: [] as (() => Promise<unknown>)[],
  sendReset: vi.fn(),
  sendChanged: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: db } }));
vi.mock("@/lib/email", () => ({ sendPasswordResetEmail: sendReset, sendPasswordChangedEmail: sendChanged }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => Promise<unknown>) => void tasks.push(task) }));

import { createLockedPassword } from "./password";
import { isPasswordResetOpen, notifyPasswordChanged, resetPassword, runAfterResponse, sendResetLink } from "./password-reset";
import { resetRateLimitsForTests } from "./rate-limit";
import { sessionStamp } from "./session-stamp";

const NOW = new Date("2026-12-29T09:00:00Z");
const OLD = "old-password";
const NEW = "new-password";
const INVALID = { ok: false, error: "RESET_LINK_INVALID" };
const DONE = { ok: true, value: { userId: "u1" } };
type Member = { id: string; email: string; emailVerified: boolean; passwordHash: string | null };
let member: Member;

const lastLink = () => new URL(sendReset.mock.calls.at(-1)![1]);
const lastToken = () => lastLink().hash.replace("#token=", "");
async function newToken() {
  await sendResetLink(member.email);
  return lastToken();
}
const later = (seconds: number) => vi.setSystemTime(NOW.getTime() + seconds * 1000);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.resetAllMocks();
  resetRateLimitsForTests();
  tasks.length = 0;
  vi.stubEnv("AUTH_SECRET", "password-reset-test-secret");
  vi.stubEnv("PASSWORD_RESET_ENABLED", "true");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_FROM", "Potata <no-reply@example.test>");
  vi.stubEnv("NEXTAUTH_URL", "https://potata.example");
  vi.stubEnv("ADMIN_EMAILS", "boss@example.test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  sendReset.mockResolvedValue({ success: true });
  sendChanged.mockResolvedValue({ success: true });
  member = { id: "u1", email: "a@example.test", emailVerified: true, passwordHash: await bcrypt.hash(OLD, 4) };
  db.findUnique.mockImplementation(async ({ where }) => (where.id === member.id || where.email === member.email ? { ...member } : null));
  db.updateMany.mockImplementation(async ({ where, data }) => {
    if (where.id !== member.id || where.passwordHash !== member.passwordHash) return { count: 0 };
    member.passwordHash = data.passwordHash;
    return { count: 1 };
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("isPasswordResetOpen", () => {
  it("is open only when everything it needs is set", () => {
    expect(isPasswordResetOpen()).toBe(true);
  });

  it.each([
    ["PASSWORD_RESET_ENABLED", undefined], ["PASSWORD_RESET_ENABLED", "TRUE"], ["PASSWORD_RESET_ENABLED", "1"], ["PASSWORD_RESET_ENABLED", "true "],
    ["RESEND_API_KEY", undefined], ["RESEND_API_KEY", ""],
    ["EMAIL_FROM", undefined], ["EMAIL_FROM", ""],
    ["NEXTAUTH_URL", undefined], ["NEXTAUTH_URL", ""], ["NEXTAUTH_URL", "http://potata.example"], ["NEXTAUTH_URL", "potata.example"],
  ])("is closed when %s is %j", (name, value) => {
    vi.stubEnv(name, value);
    expect(isPasswordResetOpen()).toBe(false);
  });
});

describe("sendResetLink", () => {
  it.each([
    ["with a password", () => {}],
    ["who only uses Google", () => { member.passwordHash = null; }],
    ["whose password was turned off", () => { member.passwordHash = createLockedPassword(); }],
  ])("sends one link to a member %s", async (_name, prepare) => {
    prepare();
    await sendResetLink("a@example.test");
    expect(sendReset).toHaveBeenCalledOnce();
    expect(sendReset.mock.calls[0]![0]).toBe("a@example.test");
    const link = lastLink();
    expect([link.origin, link.pathname, link.search]).toEqual(["https://potata.example", "/reset-password", ""]);
    expect(link.hash).toMatch(/^#token=u1\.\d{10}\.[0-9a-f]{64}$/);
  });

  it.each([
    ["nobody", () => { member.email = "other@example.test"; }],
    ["a member who has not confirmed the email", () => { member.emailVerified = false; }],
    ["an administrator", () => { vi.stubEnv("ADMIN_EMAILS", "A@Example.test"); }],
  ])("sends nothing to %s and does not say why", async (_name, prepare) => {
    prepare();
    await sendResetLink("a@example.test");
    expect(sendReset).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("logs only the kind of a failed delivery", async () => {
    sendReset.mockResolvedValue({ success: false, error: Object.assign(new Error("a@example.test"), { code: "RESEND_ERROR" }) });
    await sendResetLink("a@example.test");
    expect(vi.mocked(console.error).mock.calls).toEqual([["[password-reset] link mail failed:", { name: "Error", code: "RESEND_ERROR" }]]);
  });
});

describe("resetPassword", () => {
  it.each([
    ["with a password", () => {}],
    ["who only uses Google", () => { member.passwordHash = null; }],
    ["whose password was turned off", () => { member.passwordHash = createLockedPassword(); }],
  ])("sets the password of a member %s, once per link", async (_name, prepare) => {
    prepare();
    const token = await newToken();
    expect(await resetPassword(token, NEW)).toEqual(DONE);
    expect(await bcrypt.compare(NEW, member.passwordHash!)).toBe(true);
    expect(bcrypt.getRounds(member.passwordHash!)).toBe(10);
    db.updateMany.mockClear();
    expect(await resetPassword(token, "third-password")).toEqual(INVALID);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("ends the other links when one is used", async () => {
    const first = await newToken();
    later(1);
    const second = await newToken();
    expect(first).not.toBe(second);
    expect(await resetPassword(second, NEW)).toEqual(DONE);
    expect(await resetPassword(first, "third-password")).toEqual(INVALID);
  });

  it("ends a link when the same password is hashed again at the same cost", async () => {
    const previous = member.passwordHash!;
    const token = await newToken();
    member.passwordHash = await bcrypt.hash(OLD, bcrypt.getRounds(previous));
    expect(member.passwordHash).not.toBe(previous);
    expect(member.passwordHash.slice(0, 7)).toBe(previous.slice(0, 7));
    expect(await resetPassword(token, NEW)).toEqual(INVALID);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("ends a link when one locked value replaces another", async () => {
    const previous = createLockedPassword();
    member.passwordHash = previous;
    const token = await newToken();
    member.passwordHash = createLockedPassword();
    expect(member.passwordHash).not.toBe(previous);
    expect(await resetPassword(token, NEW)).toEqual(INVALID);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("works until just before thirty minutes have passed", async () => {
    const token = await newToken();
    later(1800);
    db.findUnique.mockClear();
    expect(await resetPassword(token, NEW)).toEqual(INVALID);
    expect(db.findUnique).not.toHaveBeenCalled();
    later(1799);
    expect(await resetPassword(token, NEW)).toEqual(DONE);
  });

  it("refuses a value that was not made for this member and this time", async () => {
    const [id, expires, signature] = (await newToken()).split(".");
    member = { ...member };
    const changed = [
      `${id}.${Number(expires) + 60}.${signature}`,
      `u2.${expires}.${signature}`,
      `${id}.${expires}.${sessionStamp("u1", member.passwordHash)}`,
      `${id}.${expires}.${"0".repeat(64)}`,
    ];
    vi.stubEnv("AUTH_SECRET", "another-secret");
    changed.push(await newToken());
    vi.stubEnv("AUTH_SECRET", "password-reset-test-secret");
    for (const token of changed) expect(await resetPassword(token, NEW), token).toEqual(INVALID);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a value of another shape before anything is read", async () => {
    const token = await newToken();
    db.findUnique.mockClear();
    for (const value of ["", token.slice(0, -1), `${token}0`, `${token}\n`, token.toUpperCase(), token.replace(".", ""), "x".repeat(100 * 1024)]) {
      expect(await resetPassword(value, NEW)).toEqual(INVALID);
    }
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ["became an administrator", () => { vi.stubEnv("ADMIN_EMAILS", "a@example.test"); }],
    ["is no longer confirmed", () => { member.emailVerified = false; }],
    ["is gone", () => { member.id = "u9"; member.email = "z@example.test"; }],
  ])("refuses the link of a member who %s", async (_name, change) => {
    const token = await newToken();
    change();
    expect(await resetPassword(token, NEW)).toEqual(INVALID);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("keeps the link usable when the new password is refused", async () => {
    const token = await newToken();
    for (const [password, error] of [["short", "PASSWORD_SHORT"], [" ".repeat(8), "PASSWORD_SHORT"], ["x".repeat(73), "PASSWORD_LONG"], [OLD, "PASSWORD_SAME"]] as const) {
      expect(await resetPassword(token, password)).toEqual({ ok: false, error });
    }
    expect(db.updateMany).not.toHaveBeenCalled();
    expect(await resetPassword(token, NEW)).toEqual(DONE);
  });

  it("does not describe the new password to someone without a valid link", async () => {
    const token = await newToken();
    expect(await resetPassword(`${token.slice(0, -64)}${"0".repeat(64)}`, "short")).toEqual(INVALID);
    expect(await resetPassword(`${token.slice(0, -64)}${"0".repeat(64)}`, OLD)).toEqual(INVALID);
  });

  it("fails when another request saved first", async () => {
    const token = await newToken();
    const saved = await bcrypt.hash("saved-by-another-request", 4);
    db.findUnique.mockImplementationOnce(async () => {
      const read = { ...member };
      member.passwordHash = saved;
      return read;
    });
    expect(await resetPassword(token, NEW)).toEqual(INVALID);
    expect(member.passwordHash).toBe(saved);
  });
});

describe("after the response", () => {
  it("never throws and logs only the kind of a failure", async () => {
    runAfterResponse(async () => { throw Object.assign(new Error("a@example.test https://potata.example/#token=x"), { code: "P1001" }); });
    expect(tasks).toHaveLength(1);
    await expect(tasks[0]!()).resolves.toBeUndefined();
    expect(vi.mocked(console.error).mock.calls).toEqual([["[password-reset] after response failed:", { name: "Error", code: "P1001" }]]);
  });

  it("tells the member that the password was changed", async () => {
    notifyPasswordChanged("u1");
    expect(db.findUnique).not.toHaveBeenCalled();
    await tasks[0]!();
    expect(sendChanged).toHaveBeenCalledExactlyOnceWith("a@example.test", "https://potata.example/forgot-password");
    sendChanged.mockResolvedValue({ success: false, error: Object.assign(new Error("a@example.test"), { code: "RESEND_ERROR" }) });
    notifyPasswordChanged("u1");
    await tasks[1]!();
    expect(vi.mocked(console.error).mock.calls).toEqual([["[password-reset] notice mail failed:", { name: "Error", code: "RESEND_ERROR" }]]);
  });

  it("does nothing while mail is closed", () => {
    vi.stubEnv("PASSWORD_RESET_ENABLED", "false");
    notifyPasswordChanged("u1");
    expect(tasks).toEqual([]);
    expect(db.findUnique).not.toHaveBeenCalled();
  });
});
