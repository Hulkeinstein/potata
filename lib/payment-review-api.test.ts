// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique } } }));
import { paymentReviewReauthMethod } from "./payment-review-api";
import { createLockedPassword } from "./password";

beforeEach(() => vi.clearAllMocks());

describe("paymentReviewReauthMethod", () => {
  it.each([
    ["회원 없음", null, "GOOGLE"], ["비밀번호 없음", { passwordHash: null }, "GOOGLE"],
    ["잠금 값", { passwordHash: createLockedPassword() }, "GOOGLE"], ["bcrypt hash", { passwordHash: "$2a$10$hash" }, "PASSWORD"],
  ])("%s", async (_label, user, expected) => {
    findUnique.mockResolvedValue(user);
    expect(await paymentReviewReauthMethod("admin-1")).toBe(expected);
  });
});
