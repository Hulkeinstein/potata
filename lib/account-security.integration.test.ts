// @vitest-environment node
/** Dedicated ephemeral DB only. Never point this suite at a development or production database. */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { changePassword, revokeSessions, type Confirmation } from "./account-security";
import { authorizeCredentials, refreshSessionToken, signInSessionToken } from "./auth-providers";
import { createLockedPassword, hasPassword } from "./password";
import { prisma } from "./prisma";
import { DAY_MS, rateLimitStorageKey } from "./rate-limit";

// 실행 조건은 lib/order-lifecycle.integration.test.ts와 같다.
const enabled = process.env.RUN_ORDER_LIFECYCLE_INTEGRATION === "1"
  || (process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true");
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const loopback = ["127.0.0.1", "localhost"].includes(url.hostname) && ["postgres:", "postgresql:"].includes(url.protocol);
  const isolatedLocal = loopback && url.port === "55439" && ["/potata_launch_test_final", "/potata_review_test_final"].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"
    && url.port === "5432" && url.pathname === "/test";
  if (!isolatedLocal && !githubTestDatabase) throw new Error("Account security integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.");
}

const OLD = "old-password";
const byPassword: Confirmation = { method: "password", currentPassword: OLD };
const byGoogle: Confirmation = { method: "google" };
const userIds: string[] = [];
const limitKeys: string[] = [];
const nowSeconds = () => Math.floor(Date.now() / 1000);

async function createMember(passwordHash: string | null) {
  const user = await prisma.user.create({ data: { email: `account-security-${randomUUID()}@example.test`, name: "QA", emailVerified: true, passwordHash, onboardingCompletedAt: new Date() } });
  userIds.push(user.id);
  return user;
}
const signInWithGoogle = async (email: string) => (await signInSessionToken({ email }, { id: "google-sub", email }, { provider: "google" }))!;
type Shown = { readonly id: string; readonly email: string };
function request({ id: userId, email: shownEmail }: Shown, confirmation: Confirmation) {
  const signInId = randomUUID();
  limitKeys.push(`account-confirm:${userId}:${signInId}`, `account-confirm-daily:${userId}:${signInId}`);
  return { userId, shownEmail, signInId, googleAuthTime: nowSeconds(), confirmation };
}
const readPassword = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id }, select: { passwordHash: true } })).passwordHash;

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
  vi.stubEnv("AUTH_SECRET", "account-security-integration-secret");
  vi.stubEnv("RATE_LIMIT_STORE", "memory");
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

describe.skipIf(!enabled)("account security on isolated PostgreSQL", () => {
  it("lets only one of two password changes at the same moment succeed", async () => {
    const member = await createMember(await bcrypt.hash(OLD, 4));
    holdUntilBothConfirmed();
    const names = ["first-password", "second-password"];

    const results = await Promise.all(names.map((newPassword) => changePassword({ ...request(member, byPassword), newPassword })));

    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results.find(({ ok }) => !ok)).toEqual({ ok: false, error: "ACCOUNT_CHANGED" });
    const stored = (await readPassword(member.id))!;
    expect(await Promise.all(names.map((name) => bcrypt.compare(name, stored)))).toEqual(results.map(({ ok }) => ok));
  });

  it("lets only one of a change and a sign-out at the same moment succeed", async () => {
    const member = await createMember(await bcrypt.hash(OLD, 4));
    holdUntilBothConfirmed();

    const results = await Promise.all([changePassword({ ...request(member, byPassword), newPassword: "new-password" }), revokeSessions(request(member, byPassword))]);

    expect(results.map(({ ok }) => ok).sort()).toEqual([false, true]);
  });

  const change = (member: Shown, confirmation: Confirmation) => changePassword({ ...request(member, confirmation), newPassword: "new-password" });
  const revoke = (member: Shown, confirmation: Confirmation) => revokeSessions(request(member, confirmation));
  it.each([
    ["change by password", true, change, byPassword],
    ["change by Google", true, change, byGoogle],
    ["sign out by password", true, revoke, byPassword],
    ["sign out by Google", true, revoke, byGoogle],
    ["create a password", false, change, byGoogle],
    ["sign out without a password", false, revoke, byGoogle],
  ])("ends every earlier sign-in of this member only: %s", async (_name, has, run, confirmation) => {
    const [member, other] = [await createMember(has ? await bcrypt.hash(OLD, 4) : null), await createMember(null)];
    const [first, second, unrelated] = [await signInWithGoogle(member.email), await signInWithGoogle(member.email), await signInWithGoogle(other.email)];
    expect(await refreshSessionToken({ ...first })).not.toBeNull();

    expect(await run(member, confirmation)).toEqual({ ok: true, value: null });

    expect(await refreshSessionToken({ ...first })).toBeNull();
    expect(await refreshSessionToken({ ...second })).toBeNull();
    expect(await refreshSessionToken({ ...unrelated })).not.toBeNull();
    expect(await refreshSessionToken(await signInWithGoogle(member.email))).not.toBeNull();
  });

  it("refuses the old password after it was removed", async () => {
    const member = await createMember(await bcrypt.hash(OLD, 4));
    expect(await authorizeCredentials(member.email, OLD, "ip-1")).not.toBeNull();
    await revoke(member, byGoogle);
    expect(hasPassword(await readPassword(member.id))).toBe(false);
    expect(await authorizeCredentials(member.email, OLD, "ip-1")).toBeNull();
  });

  it("replaces a locked value on every sign-out", async () => {
    const member = await createMember(createLockedPassword());
    await revoke(member, byGoogle);
    expect(await readPassword(member.id)).not.toBe(member.passwordHash);
  });

  it("counts the ten minute and the daily limit apart, right after the day starts too", async () => {
    // 지난 자정을 쓴다 — 앞날로 옮기면 만료 정리가 같은 DB를 쓰는 다른 시험의 기록까지 지운다.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS + 1000) });
    const member = await createMember(await bcrypt.hash(OLD, 4));
    const wrong = request(member, { method: "password", currentPassword: "wrong" });
    for (let i = 0; i < 5; i += 1) expect(await revokeSessions(wrong)).toEqual({ ok: false, error: "WRONG_PASSWORD" });

    const keys = await Promise.all(["account-confirm", "account-confirm-daily"].map((name) => rateLimitStorageKey(`${name}:${member.id}:${wrong.signInId}`)));
    const rows = await prisma.rateLimitBucket.findMany({ where: { key: { in: keys } }, select: { count: true } });
    expect(rows).toEqual([{ count: 5 }, { count: 5 }]);
    expect(await revokeSessions({ ...wrong, confirmation: byPassword })).toEqual({ ok: false, error: "CONFIRM_LIMIT" });
  });
});
