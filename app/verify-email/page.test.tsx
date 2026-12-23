import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LanguageProvider, useLanguage } from "@/components/providers/LanguageProvider";
import VerifyEmailPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn(), back: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams("email=member@example.com"),
}));
vi.mock("next/image", () => ({ default: () => <span /> }));
function SwitchLanguage() {
  const { setLocale } = useLanguage();
  return <button onClick={() => setLocale("ko")}>한국어</button>;
}
describe("email verification view", () => {
  it("renders eight code fields and disables verification until complete", () => {
    // Given / When
    render(<LanguageProvider initialLocale="en"><VerifyEmailPage /></LanguageProvider>);
    // Then
    expect(screen.getAllByRole("textbox")).toHaveLength(8);
    expect(screen.getByRole("button", { name: "Verify" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("me***@example.com")).toBeTruthy();
  });
  it("enables verification only after all eight digits are filled", () => {
    render(<LanguageProvider initialLocale="en"><VerifyEmailPage /></LanguageProvider>);
    const fields = screen.getAllByRole("textbox");
    const verifyButton = screen.getByRole("button", { name: "Verify" });
    // 마지막 칸을 마지막에 채우면 바로 전송되므로 먼저 채운다.
    for (const index of [7, 0, 1, 2, 3, 4]) fireEvent.change(fields[index]!, { target: { value: "1" } });
    expect(verifyButton.hasAttribute("disabled")).toBe(true);
    for (const index of [5, 6]) fireEvent.change(fields[index]!, { target: { value: "1" } });
    expect(verifyButton.hasAttribute("disabled")).toBe(false);
  });
  it("returns to sign up when resend reports that attempts are used up", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false, error: "인증 시도 횟수를 초과했습니다. 다시 회원가입을 시도해주세요.", tooManyAttempts: true }, { status: 429 })));
    try {
      render(<LanguageProvider initialLocale="en"><VerifyEmailPage /></LanguageProvider>);
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Resend verification code" })); });
      expect(screen.getByText("Too many verification attempts. Please sign up again.")).toBeTruthy();
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(router.replace).toHaveBeenCalledWith("/signup");
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
  it("preserves code input when changing locale", () => {
    // Given
    render(<LanguageProvider initialLocale="en"><VerifyEmailPage /><SwitchLanguage /></LanguageProvider>);
    fireEvent.change(screen.getByRole("textbox", { name: "Verification code digit 1" }), { target: { value: "7" } });
    // When
    fireEvent.click(screen.getByRole("button", { name: "한국어" }));
    // Then
    expect(screen.getByRole("textbox", { name: "인증 코드 1번째 숫자" }).getAttribute("value")).toBe("7");
    expect(screen.getByRole("button", { name: "인증하기" })).toBeTruthy();
  });
});
