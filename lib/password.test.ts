// @vitest-environment node
import bcrypt from "bcryptjs";
import { describe, expect, it } from "vitest";
import { createLockedPassword, hasPassword } from "./password";

describe("password state", () => {
  it.each([null, undefined, ""])("값이 없으면 비밀번호가 없다: %j", (value) => {
    expect(hasPassword(value)).toBe(false);
  });
  it("bcrypt hash는 비밀번호다", async () => {
    expect(hasPassword(await bcrypt.hash("password-1", 4))).toBe(true);
  });
  it("잠금 값은 비밀번호가 아니고 매번 다르며 어떤 입력과도 맞지 않는다", async () => {
    const locked = createLockedPassword();
    expect(hasPassword(locked)).toBe(false);
    expect(createLockedPassword()).not.toBe(locked);
    expect(await bcrypt.compare(locked, locked)).toBe(false);
  });
});
