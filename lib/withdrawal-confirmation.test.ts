// @vitest-environment node
import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique, isAdmin } = vi.hoisted(() => ({ findUnique: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique } } }));
vi.mock("@/lib/admin", () => ({ isAdmin }));

import { createLockedPassword } from "./password";
import { resetRateLimitsForTests } from "./rate-limit";
import { sessionStamp } from "./session-stamp";
import { confirmWithdrawal, recheckConfirmed, type WithdrawalRequest } from "./withdrawal-confirmation";

const NOW = Date.parse("2026-12-30T09:00:00Z");
const PASSWORD = "current-password";
const member = { email: "a@example.test", passwordHash: bcrypt.hashSync(PASSWORD, 4) };
let password: WithdrawalRequest;
const google = (googleAuthTime: number | undefined): WithdrawalRequest => ({
  ...password, confirmation: { method: "google" }, googleAuthTime,
});
const refused = (error: string) => ({ ok: false, error });
const lockedRead = vi.fn();
const tx = { user: { findUnique: lockedRead } } as unknown as Prisma.TransactionClient;

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "withdrawal-confirmation-test-only");
  password = {
    userId: "u1", shownEmail: member.email, signInId: "A", googleAuthTime: undefined,
    confirmation: { method: "password", currentPassword: PASSWORD },
    sessionStamp: sessionStamp("u1", member.passwordHash),
  };
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.clearAllMocks();
  resetRateLimitsForTests();
  isAdmin.mockReturnValue(false);
  findUnique.mockResolvedValue(member);
  lockedRead.mockResolvedValue(member);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function confirm(request: WithdrawalRequest) {
  const result = await confirmWithdrawal(request);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe("confirmWithdrawal", () => {
  it("현재 비밀번호로 확인한 회원의 대조 값을 보관한다", async () => {
    const confirmed = await confirm(password);
    expect(confirmed).toMatchObject({ userId: password.userId, ...member });
    expect(confirmed).not.toHaveProperty("currentPassword");
    expect(await recheckConfirmed(tx, confirmed)).toBeNull();
    expect(lockedRead).toHaveBeenCalledWith(expect.objectContaining({ where: { id: password.userId } }));
    expect(findUnique).toHaveBeenCalledTimes(1);
  });

  it.each([NOW / 1000 - 601, NOW / 1000 + 1, undefined])("오래됐거나 미래이거나 없는 Google 인증은 거절한다 (%#)", async (time) => {
    expect(await confirmWithdrawal(google(time))).toEqual(refused("GOOGLE_CONFIRM_REQUIRED"));
  });

  it.each([null, createLockedPassword()])("사용할 비밀번호가 없으면 Google로만 확인한다 (%#)", async (passwordHash) => {
    findUnique.mockResolvedValue({ ...member, passwordHash });
    password = { ...password, sessionStamp: sessionStamp(password.userId, passwordHash) };
    expect(await confirmWithdrawal({ ...password, googleAuthTime: NOW / 1000 })).toEqual(refused("GOOGLE_CONFIRM_REQUIRED"));
    expect(await confirmWithdrawal(google(undefined))).toEqual(refused("GOOGLE_CONFIRM_REQUIRED"));
    expect(await confirm(google(NOW / 1000))).toMatchObject({ passwordHash });
  });

  it("회원이 없거나 화면 이메일이 다르면 거절한다", async () => {
    findUnique.mockResolvedValueOnce(null);
    expect(await confirmWithdrawal(password)).toEqual(refused("NOT_SIGNED_IN"));
    expect(await confirmWithdrawal({ ...password, shownEmail: "other@example.test" })).toEqual(refused("ACCOUNT_CHANGED"));
  });

  it("관리자는 Google 확인과 횟수 차감 전에 거절한다", async () => {
    isAdmin.mockReturnValue(true);
    for (let i = 0; i < 5; i += 1) expect(await confirmWithdrawal(google(undefined))).toEqual(refused("ADMIN_ACCOUNT"));
    expect(isAdmin).toHaveBeenCalledWith(member.email);
    isAdmin.mockReturnValue(false);
    expect((await confirmWithdrawal(password)).ok).toBe(true);
  });

  it("비밀번호와 Google 실패도 함께 세고 잠금 뒤 대조는 세지 않는다", async () => {
    const wrong = { ...password, confirmation: { method: "password", currentPassword: "wrong" } } as const;
    expect(await confirmWithdrawal(wrong)).toEqual(refused("WRONG_PASSWORD"));
    expect(await confirmWithdrawal(google(undefined))).toEqual(refused("GOOGLE_CONFIRM_REQUIRED"));
    for (const request of [password, google(NOW / 1000), password]) {
      expect(await recheckConfirmed(tx, await confirm(request))).toBeNull();
    }
    expect(await confirmWithdrawal(google(NOW / 1000))).toEqual(refused("CONFIRM_LIMIT"));
  });

  it("10분마다 Google 확인 5회씩 허용하고 하루 21번째는 거절한다", async () => {
    for (let round = 0; round < 4; round += 1) {
      for (let i = 0; i < 5; i += 1) expect((await confirmWithdrawal(google(Date.now() / 1000))).ok).toBe(true);
      vi.setSystemTime(Date.now() + 600_000);
    }
    expect(await confirmWithdrawal(google(Date.now() / 1000))).toEqual(refused("CONFIRM_LIMIT"));
  });
});

describe("recheckConfirmed", () => {
  it("600초 전 Google 확인도 허용하지만 잠금 대기 중 만료되면 거절한다", async () => {
    const confirmed = await confirm(google(NOW / 1000 - 600));
    expect(await recheckConfirmed(tx, confirmed)).toBeNull();
    vi.setSystemTime(NOW + 1);
    expect(await recheckConfirmed(tx, confirmed)).toBe("GOOGLE_CONFIRM_REQUIRED");
  });

  it("잠금 뒤 회원이 없거나 이메일·비밀번호·관리자 여부가 달라지면 거절한다", async () => {
    const confirmed = await confirm(password);
    lockedRead.mockResolvedValueOnce(null);
    expect(await recheckConfirmed(tx, confirmed)).toBe("NOT_SIGNED_IN");
    for (const change of [{ email: "other@example.test" }, { passwordHash: createLockedPassword() }]) {
      lockedRead.mockResolvedValueOnce({ ...member, ...change });
      expect(await recheckConfirmed(tx, confirmed)).toBe("ACCOUNT_CHANGED");
    }
    isAdmin.mockReturnValue(true);
    expect(await recheckConfirmed(tx, confirmed)).toBe("ADMIN_ACCOUNT");
  });
});
