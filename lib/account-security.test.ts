// @vitest-environment node
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, onboardingOpen } = vi.hoisted(() => ({ db: { findUnique: vi.fn(), updateMany: vi.fn() }, onboardingOpen: { current: false } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: db } }));
vi.mock("@/lib/prelaunch-access", () => ({ canCompleteOnboarding: () => onboardingOpen.current }));

import { changePassword, getAccountSecurity, revokeSessions, type Confirmation } from "./account-security";
import { createLockedPassword, hasPassword } from "./password";
import { resetRateLimitsForTests } from "./rate-limit";

const OLD = "old-password";
const NEW = "new-password";
const LONG = "long-".repeat(20);
const NOW = new Date("2026-12-28T09:00:00Z");
const nowSeconds = () => Math.floor(Date.now() / 1000);
const google: Confirmation = { method: "google" };
const withPassword = (currentPassword = OLD): Confirmation => ({ method: "password", currentPassword });

let stored: string | null;
let completed: Date | null;
const request = (confirmation: Confirmation, extra: object = {}) => ({ userId: "u1", signInId: "A", googleAuthTime: undefined as number | undefined, confirmation, ...extra });
const confirmed = () => ({ googleAuthTime: nowSeconds() - 60 });
const change = (confirmation: Confirmation, extra: object = {}) => changePassword({ ...request(confirmation, extra), newPassword: NEW, ...extra });
const done = { ok: true, value: null };
const error = (name: string) => ({ ok: false, error: name });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.clearAllMocks();
  resetRateLimitsForTests();
  onboardingOpen.current = false;
  stored = await bcrypt.hash(OLD, 4);
  completed = NOW;
  db.findUnique.mockImplementation(async () => ({ email: "a@example.test", emailVerified: true, passwordHash: stored, onboardingCompletedAt: completed }));
  db.updateMany.mockImplementation(async ({ where, data }) => {
    if (where.id !== "u1" || where.passwordHash !== stored) return { count: 0 };
    stored = data.passwordHash;
    return { count: 1 };
  });
});
afterEach(() => vi.useRealTimers());

describe("member with a password, confirmed by the current password", () => {
  it("changes the password", async () => {
    expect(await change(withPassword())).toEqual(done);
    expect(await bcrypt.compare(NEW, stored!)).toBe(true);
    expect(bcrypt.getRounds(stored!)).toBe(10);
  });

  it.each([OLD, LONG])("signs out everywhere and keeps the password (%#)", async (password) => {
    const before = (stored = await bcrypt.hash(password, 4));
    expect(await revokeSessions(request(withPassword(password)))).toEqual(done);
    expect(stored).not.toBe(before);
    expect(await bcrypt.compare(password, stored!)).toBe(true);
  });

  it("works before the profile is completed", async () => {
    completed = null;
    expect(await change(withPassword())).toEqual(done);
    expect(await revokeSessions(request(withPassword(NEW)))).toEqual(done);
  });
});

describe("member with a password, confirmed by Google", () => {
  it("sets a new password but not the same one again", async () => {
    expect(await change(google, { ...confirmed(), newPassword: OLD })).toEqual(error("PASSWORD_SAME"));
    expect(db.updateMany).not.toHaveBeenCalled();
    expect(await change(google, confirmed())).toEqual(done);
    expect(await bcrypt.compare(NEW, stored!)).toBe(true);
  });

  it("signs out everywhere and turns the password off", async () => {
    expect(await revokeSessions(request(google, confirmed()))).toEqual(done);
    expect(stored).not.toBeNull();
    expect(hasPassword(stored)).toBe(false);
  });

  it("keeps the password when this member could not sign in with Google", async () => {
    completed = null;
    expect(await revokeSessions(request(google, confirmed()))).toEqual(error("GOOGLE_CONFIRM_REQUIRED"));
    expect(db.updateMany).not.toHaveBeenCalled();
    onboardingOpen.current = true;
    expect(await revokeSessions(request(google, confirmed()))).toEqual(done);
  });
});

describe.each([["no value", () => null], ["a locked value", createLockedPassword]])("member without a password (%s)", (_name, value) => {
  beforeEach(() => { stored = value(); });

  it("sets a password after a fresh Google confirmation only", async () => {
    for (const googleAuthTime of [undefined, nowSeconds() - 301, nowSeconds() + 60]) {
      expect(await change(google, { googleAuthTime })).toEqual(error("GOOGLE_CONFIRM_REQUIRED"));
    }
    expect(db.updateMany).not.toHaveBeenCalled();
    expect(await change(google, confirmed())).toEqual(done);
    expect(await bcrypt.compare(NEW, stored!)).toBe(true);
  });

  it("is not counted when it names a password it does not have", async () => {
    for (let i = 0; i < 8; i += 1) expect(await change(withPassword(), confirmed())).toEqual(error("GOOGLE_CONFIRM_REQUIRED"));
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it.each([google, withPassword("")])("signs out everywhere without another confirmation (%#)", async (confirmation) => {
    const before = stored;
    expect(await revokeSessions(request(confirmation))).toEqual(done);
    expect(stored).not.toBe(before);
    expect(stored).not.toBeNull();
    expect(hasPassword(stored)).toBe(false);
  });
});

describe("refusals", () => {
  it.each([
    ["PASSWORD_SHORT", "short"],
    ["PASSWORD_LONG", LONG],
  ])("%s before anything is read", async (name, newPassword) => {
    expect(await change(withPassword(), { newPassword })).toEqual(error(name));
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a wrong password, a stale Google confirmation and the same password", async () => {
    expect(await change(withPassword("wrong"))).toEqual(error("WRONG_PASSWORD"));
    expect(await revokeSessions(request(withPassword("wrong")))).toEqual(error("WRONG_PASSWORD"));
    expect(await revokeSessions(request(google, { googleAuthTime: nowSeconds() - 301 }))).toEqual(error("GOOGLE_CONFIRM_REQUIRED"));
    expect(await change(withPassword(), { newPassword: OLD })).toEqual(error("PASSWORD_SAME"));
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("treats a missing member as signed out", async () => {
    db.findUnique.mockResolvedValue(null);
    expect(await change(withPassword())).toEqual(error("NOT_SIGNED_IN"));
    expect(await revokeSessions(request(google))).toEqual(error("NOT_SIGNED_IN"));
    expect(await getAccountSecurity("u1", undefined)).toEqual(error("NOT_SIGNED_IN"));
  });

  it("reports a value that changed in the meantime", async () => {
    db.updateMany.mockResolvedValue({ count: 0 });
    expect(await change(withPassword())).toEqual(error("ACCOUNT_CHANGED"));
    expect(await revokeSessions(request(withPassword()))).toEqual(error("ACCOUNT_CHANGED"));
  });
});

describe("confirmation limits", () => {
  async function exhaust(signInId: string) {
    for (let i = 0; i < 3; i += 1) await change(withPassword("wrong"), { signInId });
    for (let i = 0; i < 2; i += 1) await revokeSessions(request(withPassword("wrong"), { signInId }));
  }

  it("counts both actions together, per sign-in", async () => {
    await exhaust("A");
    expect(await change(withPassword())).toEqual(error("CONFIRM_LIMIT"));
    expect(await revokeSessions(request(withPassword()))).toEqual(error("CONFIRM_LIMIT"));
    expect(await change(withPassword(), { signInId: "B" })).toEqual(done);
    expect(await revokeSessions(request(withPassword(NEW), { signInId: "B" }))).toEqual(done);
  });

  it("does not stop a Google confirmation", async () => {
    await exhaust("A");
    expect(await change(google, confirmed())).toEqual(done);
  });

  it("allows 20 confirmations a day", async () => {
    for (let round = 0; round < 4; round += 1) {
      await exhaust("A");
      vi.setSystemTime(Date.now() + 10 * 60 * 1000);
    }
    expect(await change(withPassword())).toEqual(error("CONFIRM_LIMIT"));
    vi.setSystemTime(new Date("2026-12-29T00:00:00Z"));
    expect(await change(withPassword())).toEqual(done);
  });
});

describe("getAccountSecurity", () => {
  it.each([
    [true, true, true],
    [false, false, false],
  ])("reports the state without the stored value (%s)", async (has, fresh, available) => {
    if (!has) stored = createLockedPassword();
    completed = available ? NOW : null;
    expect(await getAccountSecurity("u1", nowSeconds() - (fresh ? 60 : 301))).toEqual({
      ok: true,
      value: { email: "a@example.test", hasPassword: has, googleConfirmed: fresh, googleAvailable: available },
    });
  });
});
