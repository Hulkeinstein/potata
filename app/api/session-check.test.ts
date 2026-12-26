// @vitest-environment node
import { encode } from "@auth/core/jwt";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// next-auth는 mock하지 않는다 — 로그인 상태를 확인하지 못한 요청이 실제 route에서 어떻게 끝나는지 본다.
const SECRET = "session-check-route-test-secret";
const { db, requestHeaders, isAdmin } = vi.hoisted(() => {
  vi.stubEnv("AUTH_SECRET", "session-check-route-test-secret");
  vi.stubEnv("AUTH_URL", undefined);
  vi.stubEnv("NEXTAUTH_URL", undefined);
  vi.stubEnv("AUTH_TRUST_HOST", "true");
  return {
    db: { userFindUnique: vi.fn(), other: vi.fn(async (): Promise<unknown> => { throw new Error("must not be read"); }) },
    requestHeaders: { current: new Headers() },
    isAdmin: vi.fn(() => true),
  };
});
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current }));
vi.mock("@/lib/admin", () => ({ isAdmin }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: db.userFindUnique },
    cartItem: { findMany: db.other },
    question: { findMany: db.other, count: db.other },
    $transaction: db.other,
  },
}));

import { NextRequest } from "next/server";
import { GET as adminQuestions } from "@/app/api/admin/questions/route";
import { GET as cart } from "@/app/api/cart/route";
import { SessionCheckUnavailableError } from "@/lib/session-check";
import { sessionStamp } from "@/lib/session-stamp";

const COOKIE = "authjs.session-token";
const member = { name: "Member", avatar: null, passwordHash: "$2a$10$stored" };

beforeEach(async () => {
  vi.clearAllMocks();
  const token = { sub: "u1", name: "Member", email: "admin@example.test", id: "u1", sessionStamp: sessionStamp("u1", member.passwordHash), signedInAt: Math.floor(Date.now() / 1000) - 60, signInId: "8d0f7f0e-2d0b-4c53-9b1a-0d6b0c1c2a10" };
  requestHeaders.current = new Headers({ host: "localhost:3000", "x-forwarded-proto": "http", cookie: `${COOKIE}=${await encode({ token, secret: SECRET, salt: COOKIE })}` });
  db.userFindUnique.mockRejectedValue(Object.assign(new Error("connect failed"), { code: "P1001" }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => vi.unstubAllEnvs());

describe("로그인 상태를 확인하지 못한 API 요청", () => {
  it("일반 API(/api/cart)는 200이 아닌 5xx로 끝나고 데이터를 읽지 않는다", async () => {
    const response = await cart();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error: expect.any(String) });
    expect(db.other).not.toHaveBeenCalled();
  });

  it("관리자 API(/api/admin/questions)는 응답을 만들지 않고 던져 5xx가 되며 데이터를 읽지 않는다", async () => {
    await expect(adminQuestions(new NextRequest("http://localhost:3000/api/admin/questions"))).rejects.toBeInstanceOf(SessionCheckUnavailableError);

    expect(isAdmin).not.toHaveBeenCalled();
    expect(db.other).not.toHaveBeenCalled();
  });

  it("같은 token이라도 확인이 되면 정상으로 돌아온다", async () => {
    db.userFindUnique.mockResolvedValue(member);
    db.other.mockResolvedValueOnce([]);

    expect((await cart()).status).toBe(200);
  });
});
