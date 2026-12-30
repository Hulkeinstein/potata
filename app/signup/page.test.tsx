import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SignupPage from "./page";

const { push, signIn, navigation } = vi.hoisted(() => ({
  push: vi.fn(), signIn: vi.fn(), navigation: { query: "" },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(navigation.query),
}));
vi.mock("next-auth/react", () => ({ signIn }));
vi.mock("next/image", () => ({ default: () => <span /> }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ locale: "ko" }) }));

describe("회원가입 후 복귀", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([
    ["", ""],
    ["/search?q=hoodie&page=2", "/search?q=hoodie&page=2"],
    ["https://example.invalid", "/"],
    ["//example.invalid", "/"],
    ["/\\example.invalid", "/"],
  ])("복귀 주소 %j를 기존 계정 링크와 Google·이메일 가입에 안전하게 전달한다", async (requested, expected) => {
    navigation.query = requested ? new URLSearchParams({ callbackUrl: requested }).toString() : "";
    const callback = expected && expected !== "/" ? "callbackUrl=" + encodeURIComponent(expected) : "";
    const destination = expected ? "/onboarding/profile?returnTo=" + encodeURIComponent(expected) : "/onboarding/profile";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
    render(<SignupPage />);
    expect(screen.getByRole("link", { name: /이미 계정이 있으신가요/ }).getAttribute("href"))
      .toBe("/login" + (callback ? "?" + callback : ""));

    fireEvent.click(screen.getByRole("button", { name: /Google로 계속하기/ }));
    expect(signIn).toHaveBeenCalledWith("google", { callbackUrl: destination }, { prompt: "select_account" });

    fireEvent.click(screen.getByRole("button", { name: "이메일로 회원가입" }));
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "member@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "password123" } });
    fireEvent.click(screen.getByRole("button", { name: "다음 — 이메일 인증" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/verify-email?email=member%40example.com" + (callback ? "&" + callback : "")));
  });
});
