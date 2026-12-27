import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// vi.hoisted: mock 참조를 vi.mock 호이스팅보다 먼저 초기화 (TDZ 회피)
const { userFindUnique, userUpsert, bcryptCompare } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpsert: vi.fn(),
  bcryptCompare: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: userFindUnique,
      upsert: userUpsert,
    },
  },
}));

vi.mock("bcryptjs", () => ({
  default: { compare: bcryptCompare },
}));

// 실제 요청 제한은 그대로 쓰고 호출(키·순서)만 기록한다 — 키 이름과 "발신지 버킷 먼저" 순서를 테스트로 고정하기 위해
vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rate-limit")>();
  return { ...actual, consumeRateLimit: vi.fn(actual.consumeRateLimit) };
});

import { authorizeCredentials, refreshSessionToken, SESSION_MAX_LIFETIME_SECONDS, signInSessionToken, syncOAuthUser } from "./auth-providers";
import { consumeRateLimit, resetRateLimitsForTests } from "./rate-limit";
import { sessionStamp } from "./session-stamp";

const verifiedUser = {
  id: "u1",
  email: "a@b.com",
  name: "A",
  avatar: null,
  passwordHash: "$2a$10$hash",
  emailVerified: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimitsForTests();
  vi.stubEnv("AUTH_SECRET", "unit-test-secret");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const IP = "203.0.113.7";

describe("authorizeCredentials", () => {
  it("이메일/비밀번호 누락 시 null", async () => {
    expect(await authorizeCredentials(undefined, "pw", IP)).toBeNull();
    expect(await authorizeCredentials("a@b.com", undefined, IP)).toBeNull();
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it("존재하지 않는 유저면 null", async () => {
    userFindUnique.mockResolvedValue(null);
    expect(await authorizeCredentials("a@b.com", "pw", IP)).toBeNull();
  });

  it("가입할 때처럼 이메일을 정규화해 조회하고, 같은 횟수로 센다", async () => {
    userFindUnique.mockResolvedValue(verifiedUser);
    bcryptCompare.mockResolvedValue(true);

    expect(await authorizeCredentials(" A@B.com ", "pw", IP)).toMatchObject({ id: "u1" });

    expect(userFindUnique).toHaveBeenCalledWith({
      where: { email: "a@b.com" },
      select: { id: true, email: true, name: true, avatar: true, passwordHash: true, emailVerified: true },
    });
    expect(vi.mocked(consumeRateLimit).mock.calls.map(([key]) => key)).toEqual([`login-ip:${IP}`, "login:a@b.com"]);
  });

  it("잠금 값이 저장된 유저는 비교하지 않고 null", async () => {
    userFindUnique.mockResolvedValue({ ...verifiedUser, passwordHash: "!locked-value" });
    bcryptCompare.mockResolvedValue(true);
    expect(await authorizeCredentials("a@b.com", "!locked-value", IP)).toBeNull();
    expect(bcryptCompare).not.toHaveBeenCalled();
  });

  it("미인증(emailVerified=false) 유저면 null", async () => {
    userFindUnique.mockResolvedValue({ ...verifiedUser, emailVerified: false });
    expect(await authorizeCredentials("a@b.com", "pw", IP)).toBeNull();
    expect(bcryptCompare).not.toHaveBeenCalled();
  });

  it("OAuth 전용 유저(passwordHash=null)는 비밀번호 로그인 불가 → null", async () => {
    userFindUnique.mockResolvedValue({ ...verifiedUser, passwordHash: null });
    expect(await authorizeCredentials("a@b.com", "pw", IP)).toBeNull();
    expect(bcryptCompare).not.toHaveBeenCalled(); // null 가드가 compare 호출 차단
  });

  it("비밀번호 불일치면 null", async () => {
    userFindUnique.mockResolvedValue(verifiedUser);
    bcryptCompare.mockResolvedValue(false);
    expect(await authorizeCredentials("a@b.com", "wrong", IP)).toBeNull();
  });

  it("정상 자격증명이면 user 반환", async () => {
    userFindUnique.mockResolvedValue(verifiedUser);
    bcryptCompare.mockResolvedValue(true);
    expect(await authorizeCredentials("a@b.com", "pw", IP)).toEqual({
      id: "u1",
      email: "a@b.com",
      name: "A",
      image: null,
      sessionStamp: sessionStamp("u1", verifiedUser.passwordHash),
    });
  });

  it("비교한 행을 다시 읽지 않고 그 행의 값으로 상태 값을 만든다", async () => {
    userFindUnique.mockResolvedValueOnce(verifiedUser).mockResolvedValue({ ...verifiedUser, passwordHash: "$2a$10$newer" });
    bcryptCompare.mockResolvedValue(true);

    const user = await authorizeCredentials("a@b.com", "pw", IP);

    expect(bcryptCompare).toHaveBeenCalledWith("pw", verifiedUser.passwordHash);
    expect(user?.sessionStamp).toBe(sessionStamp("u1", verifiedUser.passwordHash));
    expect(userFindUnique).toHaveBeenCalledOnce();
  });
});

describe("authorizeCredentials 횟수 제한", () => {
  it("같은 주소로 반복 시도하면 비밀번호 확인 없이 막는다", async () => {
    userFindUnique.mockResolvedValue(verifiedUser);
    bcryptCompare.mockResolvedValue(false);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(await authorizeCredentials("a@b.com", "wrong", IP)).toBeNull();
    }
    bcryptCompare.mockResolvedValue(true);

    expect(await authorizeCredentials("a@b.com", "correct", IP)).toBeNull();
    expect(bcryptCompare).toHaveBeenCalledTimes(10); // 11번째는 비교 자체를 하지 않는다
  });
});

describe("authorizeCredentials 발신지 횟수 제한", () => {
  it("같은 발신지에서 이메일을 바꿔 가며 시도해도 50회를 넘으면 비밀번호 확인 없이 막는다", async () => {
    userFindUnique.mockResolvedValue(verifiedUser);
    bcryptCompare.mockResolvedValue(false);

    for (let attempt = 0; attempt < 50; attempt += 1) {
      expect(await authorizeCredentials(`user${attempt}@b.com`, "wrong", IP)).toBeNull();
    }
    bcryptCompare.mockResolvedValue(true);

    expect(await authorizeCredentials("a@b.com", "correct", IP)).toBeNull();
    expect(bcryptCompare).toHaveBeenCalledTimes(50); // 51번째는 비교 자체를 하지 않는다
  });

  it("발신지 버킷(login-ip:)을 먼저 보고, 막히면 이메일 버킷은 건드리지 않는다", async () => {
    userFindUnique.mockResolvedValue(verifiedUser);
    bcryptCompare.mockResolvedValue(false);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await authorizeCredentials(`user${attempt}@b.com`, "wrong", IP);
    }
    vi.mocked(consumeRateLimit).mockClear();

    expect(await authorizeCredentials("fresh@b.com", "pw", IP)).toBeNull();

    // 발신지가 막혔으므로 이메일 버킷은 호출조차 되지 않는다(순서가 바뀌면 fresh@b.com 버킷이 소비된다)
    expect(vi.mocked(consumeRateLimit).mock.calls).toEqual([[`login-ip:${IP}`, 50, 10 * 60 * 1000]]);
  });

  it("허용될 때는 발신지 → 이메일 순서로 정확한 키를 쓴다", async () => {
    userFindUnique.mockResolvedValue(verifiedUser);
    bcryptCompare.mockResolvedValue(true);

    await authorizeCredentials("a@b.com", "correct", IP);

    expect(vi.mocked(consumeRateLimit).mock.calls.map(([key]) => key)).toEqual([`login-ip:${IP}`, "login:a@b.com"]);
  });

  it("다른 발신지의 정상 로그인은 막지 않는다", async () => {
    userFindUnique.mockResolvedValue(verifiedUser);
    bcryptCompare.mockResolvedValue(false);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await authorizeCredentials(`user${attempt}@b.com`, "wrong", IP);
    }
    bcryptCompare.mockResolvedValue(true);

    expect(await authorizeCredentials("a@b.com", "correct", "198.51.100.9")).not.toBeNull();
  });
});

describe("syncOAuthUser", () => {
  it("returns onboarding state and preserves an existing completed profile", async () => {
    userFindUnique.mockResolvedValue({ id: "u9", onboardingCompletedAt: new Date(), name: "Chosen", avatar: "chosen.png", emailVerified: true });
    userUpsert.mockResolvedValue({ id: "u9", onboardingCompletedAt: new Date() });
    const result = await syncOAuthUser({ email: "g@b.com", name: "Google", image: "http://x/p.png" });
    expect(result).toMatchObject({ userId: "u9", created: false, needsOnboarding: false });
    expect(userUpsert).toHaveBeenCalledWith({
      where: { email: "g@b.com" },
      update: { emailVerified: true },
      create: { email: "g@b.com", name: "Google", avatar: "http://x/p.png", emailVerified: true },
      select: { id: true, onboardingCompletedAt: true },
    });
  });

  it("신규 유저 생성 시 passwordHash를 쓰지 않음", async () => {
    userFindUnique.mockResolvedValue(null);
    userUpsert.mockResolvedValue({ id: "u1", onboardingCompletedAt: null });
    await syncOAuthUser({ email: "a@b.com", name: "A", image: null });
    const arg = userUpsert.mock.calls[0][0];
    expect(arg.update).not.toHaveProperty("passwordHash");
    expect(arg.create).not.toHaveProperty("passwordHash");
  });

  it("인증 전 계정이 Google 로그인으로 승격되면 남아 있던 passwordHash를 폐기한다", async () => {
    // 누구든 남의 이메일로 가입 요청만 하면 비밀번호가 남을 수 있다 — 인증받지 못한 비밀번호는 신뢰하지 않는다.
    userFindUnique.mockResolvedValue({ id: "u3", onboardingCompletedAt: null, name: "victim", avatar: null, emailVerified: false });
    userUpsert.mockResolvedValue({ id: "u3", onboardingCompletedAt: null });
    await syncOAuthUser({ email: "victim@b.com", name: "Victim", image: null });
    expect(userUpsert.mock.calls[0][0].update).toEqual({ emailVerified: true, passwordHash: null });
  });

  it("이미 인증된 계정의 passwordHash는 보존한다", async () => {
    userFindUnique.mockResolvedValue({ id: "u4", onboardingCompletedAt: null, name: "Real", avatar: null, emailVerified: true });
    userUpsert.mockResolvedValue({ id: "u4", onboardingCompletedAt: null });
    await syncOAuthUser({ email: "real@b.com", name: "Real", image: null });
    expect(userUpsert.mock.calls[0][0].update).toEqual({ emailVerified: true });
  });

  it("이름 미제공 시 기본 이름을 사용(create)", async () => {
    userFindUnique.mockResolvedValue(null);
    userUpsert.mockResolvedValue({ id: "u2", onboardingCompletedAt: null });
    await syncOAuthUser({ email: "n@b.com" });
    const arg = userUpsert.mock.calls[0][0];
    expect(arg.create.name).toBe("New member");
  });
});

const NOW_SECONDS = 1_800_000_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const member = { name: "Member", avatar: "member.png", passwordHash: "$2a$10$hash" };
const liveToken = (overrides: Record<string, unknown> = {}) => ({
  sub: "u1", name: "Old", email: "a@b.com", picture: "old.png", id: "u1", googleAuthTime: 1_799_999_000,
  sessionStamp: sessionStamp("u1", member.passwordHash), signedInAt: NOW_SECONDS - 60, signInId: "8d0f7f0e-2d0b-4c53-9b1a-0d6b0c1c2a10",
  ...overrides,
});

describe("signInSessionToken", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW_SECONDS * 1000); });

  it("이메일 로그인은 비교한 행의 상태 값과 로그인 시각·식별자를 싣는다", async () => {
    const stamp = sessionStamp("u1", member.passwordHash);
    const token = await signInSessionToken({ sub: "u1" }, { id: "u1", email: "a@b.com", sessionStamp: stamp }, { provider: "credentials" });

    expect(token).toMatchObject({ id: "u1", sessionStamp: stamp, signedInAt: NOW_SECONDS });
    expect(token?.signInId).toMatch(UUID_PATTERN);
    expect(token?.googleAuthTime).toBeUndefined();
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it("로그인할 때마다 식별자가 다르다", async () => {
    const stamp = sessionStamp("u1", member.passwordHash);
    const account = { provider: "credentials" };
    const first = await signInSessionToken({}, { id: "u1", sessionStamp: stamp }, account);
    const second = await signInSessionToken({}, { id: "u1", sessionStamp: stamp }, account);
    expect(first?.signInId).not.toBe(second?.signInId);
  });

  it.each([
    ["상태 값이 없는", { id: "u1" }],
    ["id가 없는", { sessionStamp: "x" }],
  ])("%s 이메일 로그인은 null", async (_label, user) => {
    expect(await signInSessionToken({}, user, { provider: "credentials" })).toBeNull();
  });

  it("Google 로그인은 DB 회원의 id·이름·사진과 현재 상태 값을 싣는다", async () => {
    userFindUnique.mockResolvedValue({ id: "u7", ...member });
    const token = await signInSessionToken({ sub: "google-sub", name: "Google", picture: "google.png" }, { id: "google-sub", email: "g@b.com" }, { provider: "google" });

    expect(userFindUnique).toHaveBeenCalledWith({ where: { email: "g@b.com" }, select: { id: true, name: true, avatar: true, passwordHash: true } });
    expect(token).toMatchObject({
      id: "u7", name: "Member", picture: "member.png", googleAuthTime: NOW_SECONDS,
      sessionStamp: sessionStamp("u7", member.passwordHash), signedInAt: NOW_SECONDS,
    });
    expect(token?.signInId).toMatch(UUID_PATTERN);
  });

  it("Google이 준 인증 시각이 있으면 그 값을 쓴다", async () => {
    userFindUnique.mockResolvedValue({ id: "u7", ...member, passwordHash: null });
    const idToken = `h.${Buffer.from(JSON.stringify({ auth_time: 1_799_990_000 })).toString("base64url")}.s`;
    const token = await signInSessionToken({}, { id: "google-sub", email: "g@b.com" }, { provider: "google", id_token: idToken });
    expect(token).toMatchObject({ googleAuthTime: 1_799_990_000, sessionStamp: sessionStamp("u7", null) });
  });

  it("Google 로그인인데 회원 행이 없으면 null", async () => {
    userFindUnique.mockResolvedValue(null);
    expect(await signInSessionToken({ sub: "google-sub" }, { id: "google-sub", email: "g@b.com" }, { provider: "google" })).toBeNull();
  });

  it("Google 로그인인데 이메일이 없으면 조회하지 않고 null", async () => {
    expect(await signInSessionToken({}, { id: "google-sub" }, { provider: "google" })).toBeNull();
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it.each([null, undefined, { provider: "other" }])("알 수 없는 로그인 방식은 null: %j", async (account) => {
    expect(await signInSessionToken({}, { id: "u1", email: "a@b.com", sessionStamp: "x" }, account)).toBeNull();
  });
});

describe("refreshSessionToken", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW_SECONDS * 1000); userFindUnique.mockResolvedValue(member); });

  it("현재 상태와 같으면 token을 그대로 돌려주고 회원을 id로 한 번만 읽는다", async () => {
    const token = liveToken();
    expect(await refreshSessionToken(token)).toEqual(liveToken());
    expect(userFindUnique.mock.calls).toEqual([[{ where: { id: "u1" }, select: { name: true, avatar: true, passwordHash: true } }]]);
    expect(userUpsert).not.toHaveBeenCalled();
  });

  it("저장된 비밀번호 값이 바뀌면 null", async () => {
    userFindUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    expect(await refreshSessionToken(liveToken())).toBeNull();
  });

  it("비밀번호가 없던 회원에게 값이 생기면 null", async () => {
    userFindUnique.mockResolvedValue({ ...member, passwordHash: "!locked" });
    expect(await refreshSessionToken(liveToken({ sessionStamp: sessionStamp("u1", null) }))).toBeNull();
  });

  it("비밀번호가 없는 회원도 상태가 같으면 통과한다", async () => {
    userFindUnique.mockResolvedValue({ ...member, passwordHash: null });
    expect(await refreshSessionToken(liveToken({ sessionStamp: sessionStamp("u1", null) }))).not.toBeNull();
  });

  it("회원 행이 없으면 null", async () => {
    userFindUnique.mockResolvedValue(null);
    expect(await refreshSessionToken(liveToken())).toBeNull();
  });

  it("다른 회원의 상태 값은 통과하지 않는다", async () => {
    expect(await refreshSessionToken(liveToken({ sessionStamp: sessionStamp("u2", member.passwordHash) }))).toBeNull();
  });

  it.each([
    ["id", { id: undefined }],
    ["상태 값", { sessionStamp: undefined }],
    ["로그인 시각", { signedInAt: undefined }],
    ["숫자가 아닌 로그인 시각", { signedInAt: String(NOW_SECONDS - 60) }],
    ["로그인 식별자", { signInId: undefined }],
    ["빈 로그인 식별자", { signInId: "" }],
  ])("%s 없는 token은 조회하지 않고 null", async (_label, overrides) => {
    expect(await refreshSessionToken(liveToken(overrides))).toBeNull();
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it("90일 안이면 통과하고 90일이 지나면 null", async () => {
    expect(await refreshSessionToken(liveToken({ signedInAt: NOW_SECONDS - SESSION_MAX_LIFETIME_SECONDS + 1 }))).not.toBeNull();
    expect(await refreshSessionToken(liveToken({ signedInAt: NOW_SECONDS - SESSION_MAX_LIFETIME_SECONDS }))).toBeNull();
    expect(SESSION_MAX_LIFETIME_SECONDS).toBe(90 * 24 * 60 * 60);
  });

  it("조회가 실패하면 종류와 코드만 남기고, 표시만 더한 token을 돌려준다", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    userFindUnique.mockRejectedValue(Object.assign(new Error("connect failed for a@b.com at postgresql://user:pw@host/db"), { code: "P1001" }));

    expect(await refreshSessionToken(liveToken())).toEqual({ ...liveToken(), checkUnavailable: true });
    expect(consoleError.mock.calls).toEqual([["[auth] session check failed:", { name: "Error", code: "P1001" }]]);
  });

  it("조회가 실패한 update는 이름·사진을 바꾸지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    userFindUnique.mockRejectedValue(new Error("connect failed"));
    expect(await refreshSessionToken(liveToken(), "update")).toEqual({ ...liveToken(), checkUnavailable: true });
  });

  it("받은 표시는 먼저 지우고, 이번 확인이 통과하면 달지 않는다", async () => {
    expect(await refreshSessionToken(liveToken({ checkUnavailable: true }))).toEqual(liveToken());
    expect(userFindUnique).toHaveBeenCalledOnce();
  });

  it("update도 받은 표시를 먼저 지운다", async () => {
    expect(await refreshSessionToken(liveToken({ checkUnavailable: true }), "update")).not.toHaveProperty("checkUnavailable");
  });

  it("표시가 달린 token도 현재 상태와 다르면 null", async () => {
    userFindUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    expect(await refreshSessionToken(liveToken({ checkUnavailable: true }))).toBeNull();
    userFindUnique.mockResolvedValue(null);
    expect(await refreshSessionToken(liveToken({ checkUnavailable: true }))).toBeNull();
  });

  it.each([
    ["상태 값이 없는", { sessionStamp: undefined }],
    ["90일이 지난", { signedInAt: NOW_SECONDS - SESSION_MAX_LIFETIME_SECONDS }],
  ])("표시가 달려 있어도 %s token은 null", async (_label, overrides) => {
    expect(await refreshSessionToken(liveToken({ ...overrides, checkUnavailable: true }))).toBeNull();
    expect(userFindUnique).not.toHaveBeenCalled();
  });

  it("secret이 없어 상태 값을 만들 수 없으면 null", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const token = liveToken();
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "");
    expect(await refreshSessionToken(token)).toBeNull();
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it("update는 이름·사진만 바꾸고 상태 값·로그인 시각·식별자는 그대로 둔다", async () => {
    const before = liveToken();
    const token = await refreshSessionToken(liveToken(), "update");
    expect(token).toEqual({ ...before, name: "Member", picture: "member.png" });
    expect(userFindUnique).toHaveBeenCalledOnce();
  });

  it("update가 아니면 이름·사진을 바꾸지 않는다", async () => {
    expect(await refreshSessionToken(liveToken())).toMatchObject({ name: "Old", picture: "old.png" });
  });

  it("update도 현재 상태와 다르면 null", async () => {
    userFindUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$changed" });
    expect(await refreshSessionToken(liveToken(), "update")).toBeNull();
  });

  it.each([
    ["회원 행이 없는", {}, null],
    ["상태 값이 없는", { sessionStamp: undefined }, member],
    ["90일이 지난", { signedInAt: NOW_SECONDS - SESSION_MAX_LIFETIME_SECONDS }, member],
  ])("update도 %s token은 null", async (_label, overrides, row) => {
    userFindUnique.mockResolvedValue(row);
    expect(await refreshSessionToken(liveToken(overrides), "update")).toBeNull();
  });

  it("예전 비밀번호로 로그인한 직후 저장된 값이 바뀌면 다음 확인에서 null", async () => {
    userFindUnique.mockResolvedValueOnce(verifiedUser);
    bcryptCompare.mockResolvedValue(true);
    const user = await authorizeCredentials("a@b.com", "old-password", IP);
    const token = await signInSessionToken({ sub: "u1" }, user!, { provider: "credentials" });
    expect(token).not.toBeNull();

    userFindUnique.mockResolvedValue({ ...member, passwordHash: "$2a$10$replaced" });
    expect(await refreshSessionToken(token!)).toBeNull();
  });
});
