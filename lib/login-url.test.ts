import { describe, expect, it } from "vitest";
import { buildLoginUrl } from "./login-url";
import { parseSafeReturnTo } from "./onboarding";

describe("로그인 후 돌아갈 주소", () => {
  it("검색어와 페이지를 로그인 화면에서 그대로 복원한다", () => {
    const url = new URL(buildLoginUrl("/search", "?q=hoodie&page=2"), "https://app.invalid");
    expect(url.pathname).toBe("/login");
    expect(parseSafeReturnTo(url.searchParams.get("callbackUrl"))).toBe("/search?q=hoodie&page=2");
  });

  it.each(["/login", "/signup", "/verify-email", "/onboarding", "/onboarding/profile", "/forgot-password"])(
    "%s에서는 이메일 없이 기존 복귀 주소만 잇는다", (path) => {
      const search = "?email=guest%40example.com&callbackUrl=%2Fsearch%3Fq%3Dhoodie%26page%3D2";
      expect(buildLoginUrl(path, search)).toBe("/login?callbackUrl=%2Fsearch%3Fq%3Dhoodie%26page%3D2");
      expect(buildLoginUrl(path, "?email=guest%40example.com")).toBe("/login");
    },
  );

  it("홈에서는 복귀 주소를 생략한다", () => {
    expect(buildLoginUrl("/", "")).toBe("/login");
  });

  it.each(["/", "//example.com", "/login?callbackUrl=/shop", "/verify-email?email=guest@example.com", "/forgot-password"])(
    "홈이나 외부·인증 주소 %s로 다시 보내지 않는다", (target) => {
      expect(buildLoginUrl("/signup", "?callbackUrl=" + encodeURIComponent(target))).toBe("/login");
    },
  );
});
