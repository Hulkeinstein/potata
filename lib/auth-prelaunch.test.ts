import type { NextAuthConfig } from "next-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { captured, findUser, sync } = vi.hoisted(() => ({
  captured: new Map<string, NextAuthConfig>(), findUser: vi.fn(), sync: vi.fn(),
}));
vi.mock("next-auth", () => ({ default: (config: NextAuthConfig) => { captured.set("auth", config); return {}; } }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: findUser } } }));
vi.mock("@/lib/auth-providers", () => ({ authorizeCredentials: vi.fn(), syncOAuthUser: sync, signInSessionToken: vi.fn(), refreshSessionToken: vi.fn() }));
import "@/auth";
import { isLegalSignupReady } from "@/lib/onboarding";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("LEGAL_DOCS_PRODUCTION_READY", "false");
  vi.stubEnv("PRELAUNCH_ONBOARDING_EMAIL", "owner@example.com");
  findUser.mockResolvedValue({ email: "owner@example.com", emailVerified: true, onboardingCompletedAt: null });
});
afterEach(() => vi.unstubAllEnvs());

async function attempt(email = "owner@example.com", verified = true) {
  const callback = captured.get("auth")?.callbacks?.signIn;
  if (!callback) throw new Error("Missing signIn callback");
  return callback({ user: { id: "google-id", email }, account: { provider: "google", type: "oauth", providerAccountId: "google-id" }, profile: { email, email_verified: verified } });
}

describe("Google prelaunch account exception", () => {
  it("allows the existing configured verified account", async () => {
    expect(await attempt()).toBe(true);
    expect(sync).toHaveBeenCalledOnce();
  });
  it("rejects an unverified Google email", async () => {
    expect(await attempt("owner@example.com", false)).toBe(false);
    expect(sync).not.toHaveBeenCalled();
  });
  it("rejects an account absent from the database", async () => {
    findUser.mockResolvedValue(null);
    expect(await attempt()).toBe(false);
    expect(sync).not.toHaveBeenCalled();
  });
  it("rejects a different incomplete account", async () => {
    findUser.mockResolvedValue({ email: "other@example.com", emailVerified: true, onboardingCompletedAt: null });
    expect(await attempt("other@example.com")).toBe(false);
  });
  it("preserves access for existing completed accounts", async () => {
    findUser.mockResolvedValue({ email: "other@example.com", emailVerified: true, onboardingCompletedAt: new Date() });
    expect(await attempt("other@example.com")).toBe(true);
  });
});

describe("Google email verification", () => {
  const completed = { email: "other@example.com", emailVerified: true, onboardingCompletedAt: new Date() };
  const incomplete = { ...completed, onboardingCompletedAt: null };
  const members = [["completed", completed], ["incomplete", incomplete], ["new", null]] as const;

  describe.each(["true", "false"])("with sign-up ready=%s", (ready) => {
    beforeEach(() => {
      vi.stubEnv("LEGAL_ENTITY_NAME", "Potata QA");
      vi.stubEnv("LEGAL_CONTACT_EMAIL", "legal@example.com");
      vi.stubEnv("LEGAL_DOCS_PRODUCTION_READY", ready);
      expect(isLegalSignupReady()).toBe(ready === "true");
    });

    it.each(members)("rejects an unverified email for a %s member", async (_label, member) => {
      findUser.mockResolvedValue(member);
      expect(await attempt("other@example.com", false)).toBe(false);
      expect(sync).not.toHaveBeenCalled();
    });
    it.each(members)("rejects a missing verification value for a %s member", async (_label, member) => {
      findUser.mockResolvedValue(member);
      const callback = captured.get("auth")?.callbacks?.signIn;
      const result = await callback?.({ user: { id: "google-id", email: "other@example.com" }, account: { provider: "google", type: "oauth", providerAccountId: "google-id" }, profile: { email: "other@example.com" } });
      expect(result).toBe(false);
      expect(sync).not.toHaveBeenCalled();
    });
    it.each(members)("keeps the sign-up rule for a verified email of a %s member", async (label, member) => {
      findUser.mockResolvedValue(member);
      const allowed = ready === "true" || label === "completed";
      expect(await attempt("other@example.com")).toBe(allowed);
      expect(sync).toHaveBeenCalledTimes(allowed ? 1 : 0);
    });
  });
});
