import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider, useLanguage } from "@/components/providers/LanguageProvider";
import { takeVerifiedEmail } from "@/lib/verified-email";
import VerifyEmailPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn(), back: vi.fn(), query: "email=member@example.com" }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(router.query),
}));
vi.mock("next/image", () => ({ default: () => <span /> }));
function SwitchLanguage() {
  const { setLocale } = useLanguage();
  return <button onClick={() => setLocale("ko")}>한국어</button>;
}
describe("email verification view", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    router.query = "email=member@example.com";
    router.replace.mockClear();
  });

  it.each(["일괄 입력", "붙여넣기", "마지막 칸 입력"])("%s 시 여덟 자리를 채우면 한 번만 인증한다", async (method) => {
    vi.useFakeTimers();
    const send = vi.fn(async () => Response.json({ success: true }));
    vi.stubGlobal("fetch", send);
    const callbackUrl = "/search?q=hoodie&page=2";
    router.query += "&callbackUrl=" + encodeURIComponent(callbackUrl);
    render(<LanguageProvider initialLocale="ko"><VerifyEmailPage /></LanguageProvider>);
    const fields = screen.getAllByRole<HTMLInputElement>("textbox");
    const code = "01234567";
    if (method === "붙여넣기") {
      fireEvent.paste(fields[0]!, { clipboardData: { getData: () => "0123 4567" } });
    } else if (method === "일괄 입력") {
      fireEvent.change(fields[0]!, { target: { value: code } });
    } else {
      fields.forEach((field, index) => fireEvent.change(field, { target: { value: code[index] } }));
    }
    expect(fields.map((field) => field.value)).toEqual([...code]);
    await act(async () => { await send.mock.results[0]?.value; });
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith("/api/auth/verify", expect.objectContaining({
      body: JSON.stringify({ email: "member@example.com", code }),
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1800); });
    expect(router.replace).toHaveBeenCalledOnce();
    const target = new URL(router.replace.mock.calls[0]![0], "https://app.invalid");
    expect(target.pathname).toBe("/login");
    expect(Object.fromEntries(target.searchParams)).toEqual({ verified: "1", callbackUrl });
    expect(takeVerifiedEmail()).toBe("member@example.com");
    expect(takeVerifiedEmail()).toBe("");
  });

  it("첫 칸은 자동 채움을 허용하고 일반 입력은 마지막 숫자만 남긴다", () => {
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    render(<LanguageProvider initialLocale="ko"><VerifyEmailPage /></LanguageProvider>);
    const fields = screen.getAllByRole<HTMLInputElement>("textbox");
    expect(fields[0]!.autocomplete).toBe("one-time-code");
    expect(fields[0]!.maxLength).toBe(8);
    fireEvent.change(fields[0]!, { target: { value: "1" } });
    fireEvent.change(fields[0]!, { target: { value: "12" } });
    expect(fields.map((field) => field.value).join("")).toBe("2");
    fireEvent.paste(fields[0]!, { clipboardData: { getData: () => "1234567" } });
    expect(fields.map((field) => field.value).join("")).toBe("1234567");
    expect(send).not.toHaveBeenCalled();
  });

  it.each(["이메일 누락", "인증", "재발송"])("%s으로 가입을 다시 시작해도 복귀 주소를 유지한다", async (reason) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false, tooManyAttempts: true }, { status: 429 })));
    const query = "callbackUrl=%2Fsearch%3Fq%3Dhoodie%26page%3D2";
    router.query = reason === "이메일 누락" ? query : router.query + "&" + query;
    render(<LanguageProvider initialLocale="en"><VerifyEmailPage /></LanguageProvider>);
    await act(async () => {
      if (reason === "인증") fireEvent.paste(screen.getAllByRole("textbox")[0]!, { clipboardData: { getData: () => "12345678" } });
      if (reason === "재발송") fireEvent.click(screen.getByRole("button", { name: "Resend verification code" }));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(router.replace).toHaveBeenCalledWith("/signup?" + query);
    expect(takeVerifiedEmail()).toBe("");
  });
  it("renders eight code fields and disables verification until complete", () => {
    // Given / When
    render(<LanguageProvider initialLocale="en"><VerifyEmailPage /></LanguageProvider>);
    // Then
    expect(screen.getAllByRole("textbox")).toHaveLength(8);
    expect(screen.getByRole("button", { name: "Verify" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("me***@example.com")).toBeTruthy();
  });
  it("enables verification only after all eight digits are filled", () => {
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    render(<LanguageProvider initialLocale="en"><VerifyEmailPage /></LanguageProvider>);
    const fields = screen.getAllByRole("textbox");
    const verifyButton = screen.getByRole("button", { name: "Verify" });
    // 마지막 칸을 마지막에 채우면 바로 전송되므로 먼저 채운다.
    for (const index of [7, 0, 1, 2, 3, 4]) fireEvent.change(fields[index]!, { target: { value: "1" } });
    expect(verifyButton.hasAttribute("disabled")).toBe(true);
    for (const index of [5, 6]) fireEvent.change(fields[index]!, { target: { value: "1" } });
    expect(verifyButton.hasAttribute("disabled")).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it.each(["인증", "재발송"])("%s 횟수를 넘긴 뒤 화면을 떠나면 가입 화면으로 끌고 가지 않는다", async (reason) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false, tooManyAttempts: true }, { status: 429 })));
    const { unmount } = render(<LanguageProvider initialLocale="en"><VerifyEmailPage /></LanguageProvider>);
    await act(async () => {
      if (reason === "인증") fireEvent.paste(screen.getAllByRole("textbox")[0]!, { clipboardData: { getData: () => "12345678" } });
      else fireEvent.click(screen.getByRole("button", { name: "Resend verification code" }));
    });
    unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(router.replace).not.toHaveBeenCalled();
  });
  it("화면이 바뀌기 전에 연달아 눌러도 한 번만 인증하고, 거절되면 다시 보낼 수 있다", async () => {
    const send = vi.fn(async () => Response.json({ success: false, error: "x" }, { status: 400 }));
    vi.stubGlobal("fetch", send);
    render(<LanguageProvider initialLocale="en"><VerifyEmailPage /></LanguageProvider>);
    const fields = screen.getAllByRole("textbox");
    for (const index of [7, 0, 1, 2, 3, 4, 5, 6]) fireEvent.change(fields[index]!, { target: { value: "1" } });
    const verifyButton = screen.getByRole("button", { name: "Verify" });
    // act 안의 클릭은 묶여 처리되어 두 번째 클릭 때도 단추가 아직 켜져 있다.
    await act(async () => { verifyButton.click(); verifyButton.click(); });
    expect(send).toHaveBeenCalledOnce();
    await act(async () => { verifyButton.click(); });
    expect(send).toHaveBeenCalledTimes(2);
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
