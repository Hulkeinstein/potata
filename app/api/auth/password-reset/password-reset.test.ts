// @vitest-environment node
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, tasks, mail } = vi.hoisted(() => ({
  db: { findUnique: vi.fn(), updateMany: vi.fn() },
  tasks: [] as (() => Promise<unknown>)[],
  mail: { reset: vi.fn(), changed: vi.fn() },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/auth", () => ({ auth: () => { throw new Error("these requests do not depend on a sign-in"); } }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: db } }));
vi.mock("@/lib/email", () => ({ sendPasswordResetEmail: mail.reset, sendPasswordChangedEmail: mail.changed }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => Promise<unknown>) => void tasks.push(task) }));

import { POST as confirm } from "@/app/api/auth/password-reset/confirm/route";
import { POST as request } from "@/app/api/auth/password-reset/request/route";
import { changePassword, revokeSessions } from "@/lib/account-security";
import { createLockedPassword } from "@/lib/password";
import { resetRateLimitsForTests } from "@/lib/rate-limit";

const NOW = new Date("2026-12-29T09:00:00Z");
const PASSWORD = "old-password";
const HASH = bcrypt.hashSync(PASSWORD, 4);
type Member = { id: string; email: string; emailVerified: boolean; passwordHash: string | null };
let members: Member[];
const find = (id: string) => members.find((member) => member.id === id)!;

function send(route: (req: Request) => Promise<Response>, body: unknown, { ip = "10.0.0.1", type = "application/json", headers = {} }: { ip?: string; type?: string | null; headers?: Record<string, string> } = {}) {
  const all = new Headers({ "x-forwarded-for": ip, ...headers });
  if (type) all.set("content-type", type);
  const bytes = new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
  return route(new Request("http://localhost:3000/api/auth/password-reset", { method: "POST", headers: all, body: bytes }));
}
const runTasks = async () => { for (const task of tasks.splice(0)) await task(); };
const seen = async (response: Response) => ({ status: response.status, body: await response.json(), headers: [...response.headers].sort() });
const result = async (response: Response) => [response.status, (await response.json()).code];
async function newToken(email = "a@example.test", ip = `token-${email}`) {
  const sent = mail.reset.mock.calls.length;
  expect((await send(request, { email }, { ip })).status).toBe(200);
  await runTasks();
  expect(mail.reset).toHaveBeenCalledTimes(sent + 1);
  expect(mail.reset.mock.calls.at(-1)![0]).toBe(email);
  return new URL(mail.reset.mock.calls.at(-1)![1]).hash.replace("#token=", "");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.resetAllMocks();
  resetRateLimitsForTests();
  tasks.length = 0;
  vi.stubEnv("AUTH_SECRET", "password-reset-route-test-secret");
  vi.stubEnv("PASSWORD_RESET_ENABLED", "true");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_FROM", "Potata <no-reply@example.test>");
  vi.stubEnv("NEXTAUTH_URL", "https://potata.example");
  vi.stubEnv("ADMIN_EMAILS", "boss@example.test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  mail.reset.mockResolvedValue({ success: true });
  mail.changed.mockResolvedValue({ success: true });
  members = [
    { id: "u1", email: "a@example.test", emailVerified: true, passwordHash: HASH },
    { id: "u2", email: "google@example.test", emailVerified: true, passwordHash: null },
    { id: "u3", email: "locked@example.test", emailVerified: true, passwordHash: createLockedPassword() },
    { id: "u4", email: "waiting@example.test", emailVerified: false, passwordHash: HASH },
    { id: "u5", email: "boss@example.test", emailVerified: true, passwordHash: HASH },
  ];
  db.findUnique.mockImplementation(async ({ where }) => {
    const member = members.find(({ id, email }) => id === where.id || email === where.email);
    return member ? { ...member, onboardingCompletedAt: NOW } : null;
  });
  db.updateMany.mockImplementation(async ({ where, data }) => {
    const member = members.find(({ id, passwordHash }) => id === where.id && passwordHash === where.passwordHash);
    if (member) member.passwordHash = data.passwordHash;
    return { count: member ? 1 : 0 };
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("asking for a link", () => {
  it("answers everyone the same way, before looking anyone up", async () => {
    const answers = [];
    for (const [i, email] of ["nobody@example.test", ...members.map((member) => member.email)].entries()) answers.push(await seen(await send(request, { email }, { ip: `10.0.1.${i}` })));
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(answers[0]).toMatchObject({ status: 200, body: { success: true } });
    expect(JSON.stringify(answers[0]!.headers)).not.toContain("set-cookie");
    expect(db.findUnique).not.toHaveBeenCalled();
    await runTasks();
    expect(mail.reset.mock.calls.map(([to]) => to)).toEqual(["a@example.test", "google@example.test", "locked@example.test"]);
  });

  it("allows two requests in thirty minutes for one email, known or not", async () => {
    const [known, unknown] = [[], []] as [unknown[], unknown[]];
    for (const [list, email] of [[known, "a@example.test"], [unknown, "nobody@example.test"]] as const) {
      for (const [i, value] of [email, ` ${email.toUpperCase()} `, email].entries()) list.push(await seen(await send(request, { email: value }, { ip: `${email}-${i}` })));
    }
    expect(known).toEqual(unknown);
    expect(known).toMatchObject([{ status: 200 }, { status: 200 }, { status: 429, body: { success: false, code: "RESET_LIMIT" } }]);
    await runTasks();
    expect(mail.reset).toHaveBeenCalledTimes(2);
    vi.setSystemTime(NOW.getTime() + 30 * 60 * 1000 - 1000);
    expect((await send(request, { email: "a@example.test" }, { ip: "later" })).status).toBe(429);
    vi.setSystemTime(NOW.getTime() + 30 * 60 * 1000);
    expect((await send(request, { email: "a@example.test" }, { ip: "later" })).status).toBe(200);
  });

  it("allows twenty requests in ten minutes from one place, without using up the email", async () => {
    for (let i = 0; i < 20; i += 1) expect((await send(request, { email: `m${i}@example.test` })).status).toBe(200);
    for (let i = 0; i < 3; i += 1) expect(await result(await send(request, { email: "a@example.test" }))).toEqual([429, "RESET_LIMIT"]);
    for (let i = 0; i < 2; i += 1) expect((await send(request, { email: "a@example.test" }, { ip: "10.0.0.2" })).status).toBe(200);
    vi.setSystemTime(NOW.getTime() + 10 * 60 * 1000);
    expect((await send(request, { email: "m30@example.test" })).status).toBe(200);
  });

  it("accepts a valid confirmation from the same address after twenty link requests", async () => {
    const ip = "10.0.0.1";
    const token = await newToken(find("u1").email, ip);
    for (let i = 1; i < 20; i += 1) expect((await send(request, { email: `m${i}@example.test` }, { ip })).status).toBe(200);
    expect(await result(await send(request, { email: "next@example.test" }, { ip }))).toEqual([429, "RESET_LIMIT"]);
    expect((await send(confirm, { token, newPassword: "new-password" }, { ip })).status).toBe(200);
  });

  it("writes the configured address into the mail, whatever the request says", async () => {
    await send(request, { email: "a@example.test" }, { headers: { host: "other.example", "x-forwarded-host": "other.example", origin: "https://other.example" } });
    await runTasks();
    expect(mail.reset.mock.calls[0]![1]).toMatch(/^https:\/\/potata\.example\/reset-password#token=/);
  });

  it("answers 200 even when the mail or the lookup fails later", async () => {
    mail.reset.mockResolvedValue({ success: false, error: Object.assign(new Error("a@example.test"), { code: "RESEND_ERROR" }) });
    expect((await send(request, { email: "a@example.test" })).status).toBe(200);
    await runTasks();
    db.findUnique.mockRejectedValue(Object.assign(new Error("a@example.test"), { code: "P1001" }));
    expect((await send(request, { email: "a@example.test" })).status).toBe(200);
    await runTasks();
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ["[password-reset] link mail failed:", { name: "Error", code: "RESEND_ERROR" }],
      ["[password-reset] after response failed:", { name: "Error", code: "P1001" }],
    ]);
  });

  it.each([["no address", "nobody"], ["an empty address", " "], ["a very long address", `${"a".repeat(243)}@example.test`]])("refuses %s", async (_name, email) => {
    expect(await result(await send(request, { email }))).toEqual([400, "INVALID_EMAIL"]);
    expect(tasks).toEqual([]);
  });
});

describe("requesting another link after the stored value changes", () => {
  async function exhaust(email: string) {
    await newToken(email);
    const token = await newToken(email);
    expect(await result(await send(request, { email }))).toEqual([429, "RESET_LIMIT"]);
    return token;
  }

  it("renews only the email limit of the member who used a link", async () => {
    const email = find("u1").email;
    const other = find("u2").email;
    await exhaust(other);
    const token = await exhaust(email);
    expect((await send(confirm, { token, newPassword: "new-password" })).status).toBe(200);
    expect((await send(confirm, { token: await newToken(email), newPassword: "third-password" })).status).toBe(200);
    expect(await result(await send(request, { email: other }))).toEqual([429, "RESET_LIMIT"]);
  });

  const account = {
    userId: "u1", shownEmail: "a@example.test", signInId: "A", googleAuthTime: undefined,
    confirmation: { method: "password", currentPassword: PASSWORD },
  } as const;

  it.each([
    ["changing the password", () => changePassword({ ...account, newPassword: "from-settings" })],
    ["signing out everywhere with a password", () => revokeSessions(account)],
    ["signing out everywhere with Google", () => revokeSessions({ ...account, confirmation: { method: "google" }, googleAuthTime: Math.floor(Date.now() / 1000) })],
  ] as const)("accepts a fresh link after %s", async (_name, act) => {
    await exhaust(account.shownEmail);
    expect(await act()).toEqual({ ok: true, value: null });
    const token = await newToken(account.shownEmail);
    expect((await send(confirm, { token, newPassword: "from-link" })).status).toBe(200);
  });
});

describe("saving a new password", () => {
  it.each(["a@example.test", "google@example.test", "locked@example.test"])("saves it once and sends one notice (%s)", async (email) => {
    const token = await newToken(email);
    const response = await seen(await send(confirm, { token, newPassword: "new-password" }));
    expect(response).toMatchObject({ status: 200, body: { success: true } });
    expect(JSON.stringify(response.headers)).not.toContain("set-cookie");
    const member = members.find((one) => one.email === email)!;
    expect(await bcrypt.compare("new-password", member.passwordHash!)).toBe(true);
    await runTasks();
    expect(mail.changed).toHaveBeenCalledExactlyOnceWith(email, "https://potata.example/forgot-password");
    expect(await result(await send(confirm, { token, newPassword: "third-password" }))).toEqual([400, "RESET_LINK_INVALID"]);
    expect(tasks).toEqual([]);
  });

  it("names each refusal and sends no notice", async () => {
    const token = await newToken();
    for (const [value, newPassword, code] of [
      ["x", "new-password", "RESET_LINK_INVALID"], [token.replace("u1.", "u9."), "new-password", "RESET_LINK_INVALID"],
      [token, "short", "PASSWORD_SHORT"], [token, "x".repeat(73), "PASSWORD_LONG"], [token, PASSWORD, "PASSWORD_SAME"],
    ]) expect(await result(await send(confirm, { token: value, newPassword }))).toEqual([400, code]);
    vi.setSystemTime(NOW.getTime() + 30 * 60 * 1000);
    expect(await result(await send(confirm, { token, newPassword: "new-password" }))).toEqual([400, "RESET_LINK_INVALID"]);
    expect(tasks).toEqual([]);
    expect(find("u1").passwordHash).toBe(HASH);
  });

  it("allows twenty tries in ten minutes from one place", async () => {
    const token = await newToken();
    for (let i = 0; i < 20; i += 1) expect((await send(confirm, { token: "x", newPassword: "new-password" })).status).toBe(400);
    expect(await result(await send(confirm, { token, newPassword: "new-password" }))).toEqual([429, "RESET_LIMIT"]);
    expect((await send(confirm, { token, newPassword: "new-password" }, { ip: "10.0.0.2" })).status).toBe(200);
  });

  it("keeps the new password when the notice cannot be sent", async () => {
    const token = await newToken();
    mail.changed.mockRejectedValue(new Error("a@example.test"));
    expect((await send(confirm, { token, newPassword: "new-password" })).status).toBe(200);
    await runTasks();
    expect(await bcrypt.compare("new-password", find("u1").passwordHash!)).toBe(true);
  });

  it("answers 500 and logs only the kind of a storage failure", async () => {
    const token = await newToken();
    db.updateMany.mockRejectedValue(Object.assign(new Error("Key (email)=(a@example.test)"), { code: "P1001" }));
    const response = await send(confirm, { token, newPassword: "new-password" });
    expect([response.status, await response.json()]).toEqual([500, { success: false, error: "서버 오류가 발생했습니다." }]);
    expect(console.error).toHaveBeenCalledExactlyOnceWith("[password-reset/confirm] error:", { name: "Error", code: "P1001" });
  });
});

describe.each([
  ["request", request, { email: "a@example.test" }],
  ["confirm", confirm, { token: "x", newPassword: "new-password" }],
] as const)("both addresses: %s", (_name, route, body) => {
  it("is closed for everyone unless mail is ready, links already sent too", async () => {
    const token = await newToken();
    db.findUnique.mockClear();
    vi.stubEnv("PASSWORD_RESET_ENABLED", "false");
    for (let i = 0; i < 25; i += 1) expect(await result(await send(route, { ...body, token }))).toEqual([503, "RESET_UNAVAILABLE"]);
    expect(tasks).toEqual([]);
    expect(db.findUnique).not.toHaveBeenCalled();
    vi.stubEnv("PASSWORD_RESET_ENABLED", "true");
    expect((await send(route, { ...body, token })).status).toBe(200);
  });

  it.each([
    ["text", { type: "text/plain" }, body, 400],
    ["a form", { type: "application/x-www-form-urlencoded" }, body, 400],
    ["no type", { type: null }, body, 400],
    ["null", {}, "null", 400],
    ["an array", {}, "[]", 400],
    ["broken JSON", {}, "{", 400],
    ["numbers", {}, { email: 1, token: 2, newPassword: 3 }, 400],
    ["too much data", {}, { ...body, filler: "x".repeat(101 * 1024) }, 413],
  ])("refuses %s before anything is read", async (_kind, options, value, status) => {
    expect((await send(route, value, options)).status).toBe(status);
    expect(db.findUnique).not.toHaveBeenCalled();
    expect(tasks).toEqual([]);
  });
});
