// @vitest-environment node
/** Dedicated ephemeral DB only. Never point this suite at a development or production database. */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendReset } = vi.hoisted(() => ({ sendReset: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/email", () => ({ sendPasswordResetEmail: sendReset, sendPasswordChangedEmail: vi.fn() }));

import { changePassword, revokeSessions } from "./account-security";
import { authorizeCredentials, refreshSessionToken, signInSessionToken } from "./auth-providers";
import { createLockedPassword } from "./password";
import { resetPassword, sendResetLink } from "./password-reset";
import { consumeResetEmailLimit } from "./password-reset-limit";
import { prisma } from "./prisma";
import { rateLimitStorageKey } from "./rate-limit";

// 실행 조건은 lib/order-lifecycle.integration.test.ts와 같다.
const enabled = process.env.RUN_ORDER_LIFECYCLE_INTEGRATION === "1"
  || (process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true");
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const loopback = ["127.0.0.1", "localhost"].includes(url.hostname) && ["postgres:", "postgresql:"].includes(url.protocol);
  const isolatedLocal = loopback && url.port === "55439" && ["/potata_launch_test_final", "/potata_review_test_final"].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"
    && url.port === "5432" && url.pathname === "/test";
  if (!isolatedLocal && !githubTestDatabase) throw new Error("Password reset integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.");
}

const OLD = "old-password";
const NEW = "new-password";
const INVALID = { ok: false, error: "RESET_LINK_INVALID" };
const userIds: string[] = [];
const limitKeys: string[] = [];
type Member = { readonly id: string; readonly email: string };

async function createMember(passwordHash: string | null) {
  const user = await prisma.user.create({ data: { email: `password-reset-${randomUUID()}@example.test`, name: "QA", emailVerified: true, passwordHash, onboardingCompletedAt: new Date() } });
  userIds.push(user.id);
  return user;
}
const withPassword = async () => createMember(await bcrypt.hash(OLD, 4));
async function newToken({ email }: Member) {
  await sendResetLink(email);
  return new URL(sendReset.mock.calls.at(-1)![1]).hash.replace("#token=", "");
}
function byPassword({ id: userId, email: shownEmail }: Member) {
  const signInId = randomUUID();
  limitKeys.push(`account-confirm:${userId}:${signInId}`, `account-confirm-daily:${userId}:${signInId}`);
  return { userId, shownEmail, signInId, googleAuthTime: undefined, confirmation: { method: "password", currentPassword: OLD } } as const;
}
const signInWithGoogle = async (email: string) => (await signInSessionToken({ email }, { id: "google-sub", email }, { provider: "google" }))!;
const readPassword = async ({ id }: Member) => (await prisma.user.findUniqueOrThrow({ where: { id }, select: { passwordHash: true } })).passwordHash!;

/** 두 요청이 모두 확인을 통과한 다음에 저장하게 한다. 기다리지 않으면 뒤 요청이 이미 바뀐 값을 읽는다. */
function holdUntilBothConfirmed() {
  const hash = bcrypt.hash.bind(bcrypt) as (value: string, cost: number) => Promise<string>;
  let waiting = 0;
  let release = () => {};
  const both = new Promise<void>((resolve) => { release = resolve; });
  vi.spyOn(bcrypt, "hash").mockImplementation((async (value: string, cost: number) => {
    if (++waiting === 2) release();
    await both;
    return hash(value, cost);
  }) as never);
}

beforeEach(() => {
  if (!enabled) return;
  vi.stubEnv("AUTH_SECRET", "password-reset-integration-secret");
  vi.stubEnv("NEXTAUTH_URL", "https://potata.example");
  vi.stubEnv("ADMIN_EMAILS", "");
  vi.stubEnv("RATE_LIMIT_STORE", "memory");
  sendReset.mockReset().mockResolvedValue({ success: true });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (enabled) {
    await prisma.rateLimitBucket.deleteMany({ where: { key: { in: await Promise.all(limitKeys.splice(0).map((key) => rateLimitStorageKey(key))) } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds.splice(0) } } });
  }
  vi.unstubAllEnvs();
});

describe.skipIf(!enabled)("password reset on isolated PostgreSQL", () => {
  it.each([
    ["changePassword", (member: Member) => changePassword({ ...byPassword(member), newPassword: NEW })],
    ["revokeSessions", (member: Member) => revokeSessions(byPassword(member))],
    ["resetPassword", async (member: Member) => resetPassword(await newToken(member), NEW)],
  ] as const)("renews only this member's email limit after %s", async (_name, act) => {
    const member = await withPassword();
    const other = await withPassword();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    for (const { email } of [member, other]) {
      limitKeys.push(`password-reset-email:${email}`);
      expect(await consumeResetEmailLimit(email)).toBe(true);
      expect(await consumeResetEmailLimit(email)).toBe(true);
      expect(await consumeResetEmailLimit(email)).toBe(false);
    }
    expect((await act(member)).ok).toBe(true);
    expect(await consumeResetEmailLimit(member.email)).toBe(true);
    expect(await consumeResetEmailLimit(other.email)).toBe(false);
  });

  it.each([["one link", 0], ["two links", 1000]])("saves only one of two passwords sent at the same moment with %s", async (_name, apart) => {
    const member = await withPassword();
    const first = await newToken(member);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + apart });
    const second = apart ? await newToken(member) : first;
    expect(first === second).toBe(apart === 0);
    holdUntilBothConfirmed();
    const names = ["first-password", "second-password"];
    const results = await Promise.all([resetPassword(first, names[0]!), resetPassword(second, names[1]!)]);
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results.find(({ ok }) => !ok)).toEqual(INVALID);
    const saved = await readPassword(member);
    expect(await Promise.all(names.map((name) => bcrypt.compare(name, saved)))).toEqual(results.map(({ ok }) => ok));
  });

  it("saves only one of a reset and a change in settings at the same moment", async () => {
    const member = await withPassword();
    const token = await newToken(member);
    holdUntilBothConfirmed();
    const [reset, change] = await Promise.all([resetPassword(token, "from-the-link"), changePassword({ ...byPassword(member), newPassword: "from-settings" })]);
    expect([reset.ok, change.ok].filter(Boolean)).toHaveLength(1);
    expect(await bcrypt.compare(reset.ok ? "from-the-link" : "from-settings", await readPassword(member))).toBe(true);
  });

  it.each([
    ["with a password", () => bcrypt.hash(OLD, 4)],
    ["who only uses Google", async () => null],
    ["whose password was turned off", async () => createLockedPassword()],
  ])("ends earlier sign-ins of a member %s and opens the new password", async (_name, value) => {
    const [member, other] = [await createMember(await value()), await createMember(null)];
    const [first, second, unrelated] = [await signInWithGoogle(member.email), await signInWithGoogle(member.email), await signInWithGoogle(other.email)];
    const token = await newToken(member);
    expect(await refreshSessionToken({ ...first })).not.toBeNull();

    expect(await resetPassword(token, NEW)).toEqual({ ok: true, value: { userId: member.id } });

    expect(await refreshSessionToken({ ...first })).toBeNull();
    expect(await refreshSessionToken({ ...second })).toBeNull();
    expect(await refreshSessionToken({ ...unrelated })).not.toBeNull();
    expect(await authorizeCredentials(member.email, OLD, "ip-1")).toBeNull();
    expect(await authorizeCredentials(member.email, NEW, "ip-1")).not.toBeNull();
    expect(await resetPassword(token, "third-password")).toEqual(INVALID);
  });

  it("ends the link when the member signs out everywhere", async () => {
    const member = await withPassword();
    const token = await newToken(member);
    expect(await revokeSessions(byPassword(member))).toEqual({ ok: true, value: null });
    expect(await resetPassword(token, NEW)).toEqual(INVALID);
    expect(await bcrypt.compare(OLD, await readPassword(member))).toBe(true);
  });
});
