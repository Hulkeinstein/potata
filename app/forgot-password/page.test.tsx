import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authMessages } from "@/lib/i18n/auth-messages";
import ForgotPasswordPage from "./page";

const { signIn, language, reset } = vi.hoisted(() => ({ signIn: vi.fn(), language: { locale: "ko" }, reset: { open: false } }));
vi.mock("@/lib/password-reset", () => ({ isPasswordResetOpen: () => reset.open }));
vi.mock("next-auth/react", () => ({ signIn }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => language }));

beforeEach(() => {
  signIn.mockReset();
  reset.open = false;
});
afterEach(() => vi.unstubAllGlobals());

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

describe.each(["ko", "en"] as const)("when mail is open (%s)", (locale) => {
  const t = authMessages[locale];
  const request = vi.fn();
  const EMAIL = "a@example.test";

  function ask() {
    fireEvent.change(screen.getByLabelText(t.email), { target: { value: EMAIL } });
    fireEvent.click(screen.getByRole("button", { name: t.resetSend }));
  }
  beforeEach(() => {
    language.locale = locale;
    reset.open = true;
    request.mockReset();
    vi.stubGlobal("fetch", request);
    render(<ForgotPasswordPage />);
  });

  it("asks once and never says whether the email is registered", async () => {
    request.mockResolvedValue({ status: 200 });
    expect(request).not.toHaveBeenCalled();
    ask();
    fireEvent.click(screen.getByRole("button", { name: t.resetSend }));
    expect(await screen.findByText(t.resetSent)).toBeTruthy();
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]![1]).toMatchObject({ method: "POST", headers: { "content-type": "application/json" } });
    expect([request.mock.calls[0]![0], JSON.parse(request.mock.calls[0]![1].body)]).toEqual(["/api/auth/password-reset/request", { email: EMAIL }]);
  });

  it.each([[400, t.invalidEmail], [429, t.resetLimited], [500, t.tryAgain]])("explains %s and lets the member ask again", async (status, text) => {
    request.mockResolvedValue({ status });
    ask();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByRole("button", { name: t.resetSend }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: t.google })).toBeTruthy();
  });

  it("falls back to Google when mail was closed in the meantime", async () => {
    request.mockResolvedValue({ status: 503 });
    ask();
    expect(await screen.findByText(t.forgotEmailSoon)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: t.google })).toBeTruthy();
  });

  it("explains a request that could not be sent", async () => {
    request.mockRejectedValue(new TypeError("offline"));
    ask();
    await waitFor(() => expect(screen.getByText(t.connection)).toBeTruthy());
  });
});
