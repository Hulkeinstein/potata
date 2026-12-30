// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findUser, findWithdrawal } = vi.hoisted(() => ({ findUser: vi.fn(), findWithdrawal: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  user: { findUnique: findUser },
  userConsent: { findFirst: findWithdrawal },
} }));
import { getProfileStatus, requireCompletedProfile } from "./onboarding-gate";

const incomplete = { onboardingCompletedAt: null, email: "member@example.com", emailVerified: true };

beforeEach(() => {
  vi.clearAllMocks();
  findWithdrawal.mockResolvedValue(null);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("LEGAL_DOCS_PRODUCTION_READY", "false");
  vi.stubEnv("PRELAUNCH_ONBOARDING_EMAIL", "");
});
afterEach(() => vi.unstubAllEnvs());

function openSignup() {
  vi.stubEnv("LEGAL_DOCS_PRODUCTION_READY", "true");
  vi.stubEnv("LEGAL_ENTITY_NAME", "Test Entity");
  vi.stubEnv("LEGAL_CONTACT_EMAIL", "legal@example.com");
}

describe("프로필 완료 확인", () => {
  it("완료한 회원은 통과한다", async () => {
    findUser.mockResolvedValue({ ...incomplete, onboardingCompletedAt: new Date() });
    expect(await getProfileStatus("u1")).toEqual({ kind: "complete" });
    expect(await requireCompletedProfile("u1")).toBeNull();
    expect(findWithdrawal).not.toHaveBeenCalled();
    expect(findUser).toHaveBeenCalledWith({
      where: { id: "u1" },
      select: { onboardingCompletedAt: true, email: true, emailVerified: true },
    });
  });

  it("탈퇴로 프로필이 비워진 계정은 401이다", async () => {
    findUser.mockResolvedValue(incomplete);
    findWithdrawal.mockResolvedValue({ id: "withdrawal" });
    expect(await getProfileStatus("u1")).toEqual({ kind: "missing" });
    expect(findWithdrawal).toHaveBeenCalledExactlyOnceWith({
      where: { userId: "u1", source: "ACCOUNT_WITHDRAWAL" },
      select: { id: true },
    });
    expect((await requireCompletedProfile("u1"))?.status).toBe(401);
  });

  it("가입이 열려 있으면 미완료 회원에게 지금 마칠 수 있다고 알린다", async () => {
    openSignup();
    findUser.mockResolvedValue(incomplete);
    const response = await requireCompletedProfile("u1");
    expect(response?.status).toBe(403);
    expect(await response?.json()).toMatchObject({ success: false, code: "ONBOARDING_REQUIRED", canComplete: true, error: expect.any(String) });
  });

  it("가입이 닫혀 있으면 지금 마칠 수 없다고 알린다", async () => {
    findUser.mockResolvedValue(incomplete);
    const response = await requireCompletedProfile("u1");
    expect(response?.status).toBe(403);
    expect(await response?.json()).toMatchObject({ code: "ONBOARDING_REQUIRED", canComplete: false });
  });

  it("미리 허용된 계정은 가입이 닫혀 있어도 마칠 수 있다", async () => {
    vi.stubEnv("PRELAUNCH_ONBOARDING_EMAIL", "member@example.com");
    findUser.mockResolvedValue(incomplete);
    expect(await getProfileStatus("u1")).toEqual({ kind: "incomplete", canComplete: true });
  });

  it("없는 계정은 401이다", async () => {
    findUser.mockResolvedValue(null);
    const response = await requireCompletedProfile("gone");
    expect(findWithdrawal).not.toHaveBeenCalled();
    expect(response?.status).toBe(401);
    expect(await response?.json()).toEqual({ success: false, error: "Unauthorized" });
  });

  it("DB 오류는 통과시키지 않고 그대로 던진다", async () => {
    findUser.mockRejectedValue(new Error("db down"));
    await expect(requireCompletedProfile("u1")).rejects.toThrow("db down");
  });
});
