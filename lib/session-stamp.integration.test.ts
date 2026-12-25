// @vitest-environment node
/** Dedicated ephemeral DB only. Never point this suite at a development or production database. */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { authorizeCredentials, refreshSessionToken, signInSessionToken } from "./auth-providers";
import { createLockedPassword } from "./password";

// 실행 조건은 lib/order-lifecycle.integration.test.ts와 같다.
const enabled = process.env.RUN_ORDER_LIFECYCLE_INTEGRATION === "1"
  || (process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true");
if (enabled) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const loopback = ["127.0.0.1", "localhost"].includes(url.hostname) && ["postgres:", "postgresql:"].includes(url.protocol);
  const isolatedLocal = loopback && url.port === "55439" && ["/potata_launch_test_final", "/potata_review_test_final"].includes(url.pathname);
  const githubTestDatabase = loopback && process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true"
    && url.port === "5432" && url.pathname === "/test";
  if (!isolatedLocal && !githubTestDatabase) throw new Error("Session check integration requires an allowlisted disposable localhost database or the GitHub Actions localhost:5432/test service.");
}

const PASSWORD = "first-password";
const userIds: string[] = [];

async function createMember(passwordHash: string | null) {
  const user = await prisma.user.create({ data: { email: `session-check-${randomUUID()}@example.test`, name: "QA", emailVerified: true, passwordHash } });
  userIds.push(user.id);
  return user;
}
/** 이메일 로그인 전체 경로: 저장된 행과 비교한 뒤 그 행의 상태로 token을 만든다. */
async function signInWithPassword(email: string) {
  const user = await authorizeCredentials(email, PASSWORD, `ip-${randomUUID()}`);
  if (!user) throw new Error("Sign-in fixture failed");
  const token = await signInSessionToken({ sub: user.id, email: user.email }, user, { provider: "credentials" });
  if (!token) throw new Error("Sign-in fixture failed");
  return token;
}
async function signInWithGoogle(email: string) {
  const token = await signInSessionToken({ email }, { id: "google-sub", email }, { provider: "google" });
  if (!token) throw new Error("Sign-in fixture failed");
  return token;
}
const setPasswordValue = (id: string, passwordHash: string | null) => prisma.user.update({ where: { id }, data: { passwordHash } });

beforeEach(() => {
  if (!enabled) return;
  vi.stubEnv("AUTH_SECRET", "session-check-integration-secret");
  vi.stubEnv("RATE_LIMIT_STORE", "memory");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  if (!enabled) return;
  await prisma.user.deleteMany({ where: { id: { in: userIds.splice(0) } } });
});

describe.skipIf(!enabled)("session check against stored member state on isolated PostgreSQL", () => {
  it("passes while the stored password value is unchanged", async () => {
    const member = await createMember(await bcrypt.hash(PASSWORD, 4));
    const token = await signInWithPassword(member.email);

    expect(await refreshSessionToken({ ...token })).toMatchObject({ id: member.id });
    expect(await refreshSessionToken({ ...token }, "update")).toMatchObject({ id: member.id, sessionStamp: token.sessionStamp, signedInAt: token.signedInAt, signInId: token.signInId });
  });

  it("stops passing once the stored password value changes", async () => {
    const member = await createMember(await bcrypt.hash(PASSWORD, 4));
    const token = await signInWithPassword(member.email);

    await setPasswordValue(member.id, await bcrypt.hash("second-password", 4));

    expect(await refreshSessionToken({ ...token })).toBeNull();
    expect(await refreshSessionToken({ ...token }, "update")).toBeNull();
  });

  it("stops passing when the same password is stored again with a new salt", async () => {
    const member = await createMember(await bcrypt.hash(PASSWORD, 4));
    const token = await signInWithPassword(member.email);

    await setPasswordValue(member.id, await bcrypt.hash(PASSWORD, 4));

    expect(await refreshSessionToken({ ...token })).toBeNull();
    expect(await refreshSessionToken(await signInWithPassword(member.email))).not.toBeNull();
  });

  it("stops passing when a member without a password gets a locked value, and again when it is replaced", async () => {
    const member = await createMember(null);
    const first = await signInWithGoogle(member.email);
    expect(await refreshSessionToken({ ...first })).toMatchObject({ id: member.id });

    await setPasswordValue(member.id, createLockedPassword());
    expect(await refreshSessionToken({ ...first })).toBeNull();

    const second = await signInWithGoogle(member.email);
    expect(await refreshSessionToken({ ...second })).toMatchObject({ id: member.id });
    await setPasswordValue(member.id, createLockedPassword());
    expect(await refreshSessionToken({ ...second })).toBeNull();
  });

  it("leaves another member's sign-in untouched", async () => {
    const hash = await bcrypt.hash(PASSWORD, 4);
    const [changed, other] = await Promise.all([createMember(hash), createMember(hash)]);
    const [changedToken, otherToken] = await Promise.all([signInWithPassword(changed.email), signInWithPassword(other.email)]);

    await setPasswordValue(changed.id, await bcrypt.hash("second-password", 4));

    expect(await refreshSessionToken({ ...changedToken })).toBeNull();
    expect(await refreshSessionToken({ ...otherToken })).toMatchObject({ id: other.id });
    expect(await refreshSessionToken({ ...otherToken, id: changed.id })).toBeNull();
  });

  it("stops passing when the member row is deleted", async () => {
    const member = await createMember(await bcrypt.hash(PASSWORD, 4));
    const token = await signInWithPassword(member.email);

    await prisma.user.delete({ where: { id: member.id } });

    expect(await refreshSessionToken({ ...token })).toBeNull();
  });

  it("does not sign in with Google when no member row exists", async () => {
    expect(await signInSessionToken({}, { id: "google-sub", email: `missing-${randomUUID()}@example.test` }, { provider: "google" })).toBeNull();
  });
});
