// @vitest-environment node
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, onboardingOpen } = vi.hoisted(() => ({ db: { findUnique: vi.fn(), updateMany: vi.fn() }, onboardingOpen: { current: false } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: db } }));
vi.mock("@/lib/prelaunch-access", () => ({ canCompleteOnboarding: () => onboardingOpen.current }));

import { changePassword, getAccountSecurity, revokeSessions, type Confirmation } from "./account-security";
import { createLockedPassword, hasPassword } from "./password";
import * as resetLimit from "./password-reset-limit";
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
const request = (confirmation: Confirmation, extra: object = {}) => ({ userId: "u1", shownEmail: "a@example.test", signInId: "A", googleAuthTime: undefined as number | undefined, confirmation, ...extra });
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

  it.each([OLD, LONG])("signs out everywhere each time and keeps the password (%#)", async (password) => {
    const seen = new Set([(stored = await bcrypt.hash(password, 4))]);
    for (let i = 0; i < 2; i += 1) {
      expect(await revokeSessions(request(withPassword(password)))).toEqual(done);
      expect(await bcrypt.compare(password, stored!)).toBe(true);
      expect(bcrypt.getRounds(stored!)).toBe(10);
      seen.add(stored!);
    }
    expect(seen.size).toBe(3);
  });

  it("works before the profile is completed", async () => {
    completed = null;
    expect(await change(withPassword())).toEqual(done);
    expect(await revokeSessions(request(withPassword(NEW)))).toEqual(done);
  });
});

describe("reset email limit", () => {
  it("keeps the limit when the stored value no longer matches", async () => {
    const { shownEmail } = request(withPassword());
    expect(await resetLimit.consumeResetEmailLimit(shownEmail)).toBe(true);
    expect(await resetLimit.consumeResetEmailLimit(shownEmail)).toBe(true);
    db.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await change(withPassword())).toEqual(error("ACCOUNT_CHANGED"));
    expect(await resetLimit.consumeResetEmailLimit(shownEmail)).toBe(false);
  });

  it("reports a saved password and logs only the error type and code when clearing fails", async () => {
    const failure = Object.assign(new Error("a@example.test"), { code: "P1001" });
    const clear = vi.spyOn(resetLimit, "clearResetEmailLimit").mockRejectedValueOnce(failure);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await change(withPassword())).toEqual(done);
      expect(await bcrypt.compare(NEW, stored!)).toBe(true);
      expect(db.updateMany).toHaveBeenCalledBefore(clear);
      expect(log.mock.calls).toEqual([["[password-reset] limit reset failed:", { name: "Error", code: "P1001" }]]);
    } finally {
      clear.mockRestore();
      log.mockRestore();
    }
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
    const seen = new Set([stored]);
    for (let i = 0; i < 2; i += 1) {
      expect(await revokeSessions(request(confirmation))).toEqual(done);
      expect(stored).not.toBeNull();
      expect(hasPassword(stored)).toBe(false);
      seen.add(stored);
    }
    expect(seen.size).toBe(3);
  });
});

describe("refusals", () => {
  it.each([
    ["PASSWORD_SHORT", "short"],
    ["PASSWORD_SHORT", " ".repeat(8)],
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

  it("confirms the member before comparing the new password with the stored one", async () => {
    expect(await change(withPassword("wrong"), { newPassword: OLD })).toEqual(error("WRONG_PASSWORD"));
    expect(await change(google, { googleAuthTime: nowSeconds() - 301, newPassword: OLD })).toEqual(error("GOOGLE_CONFIRM_REQUIRED"));
  });

  it("does nothing when another member is signed in than the one on the screen", async () => {
    const other = { shownEmail: "b@example.test" };
    for (let i = 0; i < 6; i += 1) expect(await change(withPassword(), other)).toEqual(error("ACCOUNT_CHANGED"));
    expect(await revokeSessions(request(google, { ...confirmed(), ...other }))).toEqual(error("ACCOUNT_CHANGED"));
    stored = null;
    expect(await revokeSessions(request(google, other))).toEqual(error("ACCOUNT_CHANGED"));
    expect(db.updateMany).not.toHaveBeenCalled();
    stored = await bcrypt.hash(OLD, 4);
    expect(await change(withPassword())).toEqual(done);
  });

  it("treats a missing member as signed out", async () => {
    db.findUnique.mockResolvedValue(null);
    expect(await change(withPassword())).toEqual(error("NOT_SIGNED_IN"));
    expect(await revokeSessions(request(google))).toEqual(error("NOT_SIGNED_IN"));
    expect(await getAccountSecurity("u1", undefined)).toEqual(error("NOT_SIGNED_IN"));
  });

  it("reports a value that changed in the meantime", async () => {
    const read = db.findUnique.getMockImplementation()!;
    for (const act of [() => change(withPassword()), () => revokeSessions(request(withPassword()))]) {
      stored = await bcrypt.hash(OLD, 4);
      const saved = await bcrypt.hash("saved-by-another-request", 4);
      db.findUnique.mockImplementationOnce(async () => {
        const member = await read();
        stored = saved;
        return member;
      });
      expect(await act()).toEqual(error("ACCOUNT_CHANGED"));
      expect(stored).toBe(saved);
    }
  });
});

describe("confirmation limits", () => {
  async function exhaust(signInId: string) {
    for (let i = 0; i < 3; i += 1) expect(await change(withPassword("wrong"), { signInId })).toEqual(error("WRONG_PASSWORD"));
    for (let i = 0; i < 2; i += 1) expect(await revokeSessions(request(withPassword("wrong"), { signInId }))).toEqual(error("WRONG_PASSWORD"));
  }

  it("counts both actions together, per sign-in", async () => {
    await exhaust("A");
    expect(await change(withPassword())).toEqual(error("CONFIRM_LIMIT"));
    expect(await change(withPassword(), { newPassword: OLD })).toEqual(error("CONFIRM_LIMIT"));
    expect(await revokeSessions(request(withPassword()))).toEqual(error("CONFIRM_LIMIT"));
    expect(await change(withPassword(), { signInId: "B" })).toEqual(done);
    expect(await revokeSessions(request(withPassword(NEW), { signInId: "B" }))).toEqual(done);
  });

  it("does not stop a Google confirmation", async () => {
    await exhaust("A");
    expect(await change(google, confirmed())).toEqual(done);
  });

  it("opens again after ten minutes, whatever was refused in between", async () => {
    await exhaust("A");
    vi.setSystemTime(NOW.getTime() + 599_000);
    for (let i = 0; i < 16; i += 1) expect(await change(withPassword())).toEqual(error("CONFIRM_LIMIT"));
    vi.setSystemTime(NOW.getTime() + 600_000);
    expect(await change(withPassword())).toEqual(done);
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
    [true, false, true],
    [false, true, true],
    [true, true, false],
    [false, false, false],
  ])("reports the state without the stored value (%s, %s, %s)", async (has, fresh, available) => {
    if (!has) stored = createLockedPassword();
    completed = available ? NOW : null;
    expect(await getAccountSecurity("u1", nowSeconds() - (fresh ? 60 : 301))).toEqual({
      ok: true,
      value: { email: "a@example.test", hasPassword: has, googleConfirmed: fresh, googleAvailable: available },
    });
  });
});
