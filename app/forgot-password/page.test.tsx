import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import ForgotPasswordPage from "./page";

const { signIn, language } = vi.hoisted(() => ({ signIn: vi.fn(), language: { locale: "ko" } }));
vi.mock("next-auth/react", () => ({ signIn }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => language }));

beforeEach(() => signIn.mockReset());

it.each([
  ["ko", "비밀번호를 잊으셨나요?", "Google로 계속하기", "로그인으로 돌아가기"],
  ["en", "Forgot your password?", "Continue with Google", "Back to sign in"],
])("guides the member to Google (%s)", (locale, title, button, back) => {
  const request = vi.spyOn(globalThis, "fetch");
  language.locale = locale;
  render(<ForgotPasswordPage />);
  expect(screen.getByRole("heading", { name: title })).toBeTruthy();
  expect(screen.getByRole("link", { name: back }).getAttribute("href")).toBe("/login");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(signIn).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: button }));
  expect(signIn).toHaveBeenCalledExactlyOnceWith("google", { redirectTo: "/mypage/settings#account-security" }, { prompt: "select_account" });
});
