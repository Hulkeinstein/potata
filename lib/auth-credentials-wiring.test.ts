import type { NextAuthConfig } from "next-auth";
import { describe, expect, it, vi } from "vitest";

// auth.ts 의 Credentials 배선만 검사한다 — NextAuth 설정을 가로채 우리 authorize 를 직접 부른다(auth-prelaunch.test.ts 와 같은 방식).
const { captured, authorizeCredentials, signInSessionToken, refreshSessionToken } = vi.hoisted(() => ({
  captured: new Map<string, NextAuthConfig>(),
  authorizeCredentials: vi.fn(async () => null),
  signInSessionToken: vi.fn(),
  refreshSessionToken: vi.fn(),
}));
vi.mock("next-auth", () => ({ default: (config: NextAuthConfig) => { captured.set("auth", config); return {}; } }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/auth-providers", () => ({ authorizeCredentials, syncOAuthUser: vi.fn(), signInSessionToken, refreshSessionToken }));
import "@/auth";
import { authLogger } from "@/lib/auth-logger";

type CredentialsOptions = { authorize: (credentials: Record<string, unknown>, request: Request) => Promise<unknown> };

describe("auth.ts Credentials 배선", () => {
  it("오류 기록은 공용 logger를 쓴다", () => {
    expect(captured.get("auth")?.logger).toBe(authLogger);
  });

  it("로그인 요청의 발신지 IP(x-forwarded-for 첫 값)를 authorizeCredentials 에 넘긴다", async () => {
    const providers = captured.get("auth")?.providers ?? [];
    const credentials = providers.find((provider) => typeof provider === "object" && "id" in provider && provider.id === "credentials") as
      | { options: CredentialsOptions }
      | undefined;
    expect(credentials).toBeDefined();

    const request = new Request("http://localhost/api/auth/callback/credentials", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
    });
    await credentials!.options.authorize({ email: "a@b.com", password: "pw" }, request);

    expect(authorizeCredentials).toHaveBeenCalledWith("a@b.com", "pw", "203.0.113.9");
  });
});

type JwtCallback = (params: Record<string, unknown>) => Promise<unknown>;
type SessionCallback = (params: Record<string, unknown>) => Promise<Record<string, unknown>>;

describe("auth.ts 로그인 확인 배선", () => {
  const jwt = () => captured.get("auth")?.callbacks?.jwt as unknown as JwtCallback;

  it("로그인할 때는 signInSessionToken의 결과를 그대로 돌려준다", async () => {
    const token = { sub: "u1" };
    const user = { id: "u1" };
    const account = { provider: "credentials" };
    signInSessionToken.mockResolvedValueOnce({ id: "u1" }).mockResolvedValueOnce(null);

    expect(await jwt()({ token, user, account, trigger: "signIn" })).toEqual({ id: "u1" });
    expect(await jwt()({ token, user, account, trigger: "signIn" })).toBeNull();
    expect(signInSessionToken).toHaveBeenCalledWith(token, user, account);
    expect(refreshSessionToken).not.toHaveBeenCalled();
  });

  it.each([undefined, "update"])("로그인이 아닌 호출(trigger=%s)은 refreshSessionToken의 결과를 그대로 돌려준다", async (trigger) => {
    signInSessionToken.mockClear();
    const token = { id: "u1" };
    refreshSessionToken.mockResolvedValueOnce(token).mockResolvedValueOnce(null);

    expect(await jwt()({ token, trigger })).toBe(token);
    expect(await jwt()({ token, trigger })).toBeNull();
    expect(refreshSessionToken).toHaveBeenLastCalledWith(token, trigger);
    expect(signInSessionToken).not.toHaveBeenCalled();
  });

  it("session 응답에는 id·사진·Google 인증 시각만 더한다", async () => {
    const session = captured.get("auth")?.callbacks?.session as unknown as SessionCallback;
    const result = await session({
      session: { user: { name: "A", email: "a@b.com", image: null }, expires: "2030-01-01T00:00:00.000Z" },
      token: { id: "u1", picture: "a.png", googleAuthTime: 5, sessionStamp: "stamp", signedInAt: 1, signInId: "sign-in-id" },
    });

    expect(result).toEqual({ user: { id: "u1", name: "A", email: "a@b.com", image: "a.png" }, expires: "2030-01-01T00:00:00.000Z", googleAuthTime: 5 });
  });

  it("확인하지 못한 token이면 user: null과 표시만 싣는다", async () => {
    const session = captured.get("auth")?.callbacks?.session as unknown as SessionCallback;
    const result = await session({
      session: { user: { name: "A", email: "a@b.com", image: null }, expires: "2030-01-01T00:00:00.000Z" },
      token: { id: "u1", email: "a@b.com", picture: "a.png", googleAuthTime: 5, sessionStamp: "stamp", signedInAt: 1, signInId: "sign-in-id", checkUnavailable: true },
    });

    expect(result).toEqual({ user: null, expires: "2030-01-01T00:00:00.000Z", checkUnavailable: true });
  });
});
