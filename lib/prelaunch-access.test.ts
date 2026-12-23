import { afterEach, describe, expect, it, vi } from "vitest";
import { canCompleteOnboarding, isPrelaunchOnboardingUser } from "./prelaunch-access";

afterEach(() => vi.unstubAllEnvs());

describe("canCompleteOnboarding", () => {
  const user = { email: "owner@example.com", emailVerified: true };
  it("follows signup readiness first, then the configured account", () => {
    vi.stubEnv("LEGAL_DOCS_PRODUCTION_READY", "false");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PRELAUNCH_ONBOARDING_EMAIL", "");
    expect(canCompleteOnboarding(user)).toBe(false);
    vi.stubEnv("PRELAUNCH_ONBOARDING_EMAIL", "owner@example.com");
    expect(canCompleteOnboarding(user)).toBe(true);
    expect(canCompleteOnboarding({ ...user, email: "other@example.com" })).toBe(false);
    vi.stubEnv("LEGAL_DOCS_PRODUCTION_READY", "true");
    vi.stubEnv("LEGAL_ENTITY_NAME", "Test Entity");
    vi.stubEnv("LEGAL_CONTACT_EMAIL", "legal@example.com");
    expect(canCompleteOnboarding({ ...user, email: "other@example.com" })).toBe(true);
  });
});

describe("prelaunch onboarding access", () => {
  it("allows only the configured existing verified account", () => {
    vi.stubEnv("PRELAUNCH_ONBOARDING_EMAIL", "owner@example.com");
    expect(isPrelaunchOnboardingUser({ email: "owner@example.com", emailVerified: true })).toBe(true);
  });
  it.each([null, { email: "other@example.com", emailVerified: true }, { email: "owner@example.com", emailVerified: false }])("denies missing, different, or unverified account %j", (user) => {
    vi.stubEnv("PRELAUNCH_ONBOARDING_EMAIL", "owner@example.com");
    expect(isPrelaunchOnboardingUser(user)).toBe(false);
  });
  it.each(["", "owner@example.com,other@example.com"])("fails closed for invalid single-email configuration %s", (value) => {
    vi.stubEnv("PRELAUNCH_ONBOARDING_EMAIL", value);
    expect(isPrelaunchOnboardingUser({ email: "owner@example.com", emailVerified: true })).toBe(false);
  });
});
