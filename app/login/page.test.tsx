import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VerifyEmailPage from "../verify-email/page";
import LoginPage from "./page";

const { signInMock, getSessionMock, pushMock, replaceMock, navigation } = vi.hoisted(() => ({ signInMock: vi.fn(), getSessionMock: vi.fn(), pushMock: vi.fn(), replaceMock: vi.fn(), navigation: { query: "", status: "unauthenticated" } }));
const language = vi.hoisted(() => ({ locale: "ko" }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => language }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: pushMock, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(navigation.query),
}));
vi.mock("next-auth/react", () => ({
  signIn: signInMock,
  getSession: getSessionMock,
  useSession: () => ({ status: navigation.status }),
}));
vi.mock("next/image", () => ({
  default: ({ alt }: { readonly alt: string }) => <span role="img" aria-label={alt} />,
}));
vi.mock("next/link", () => ({
  default: ({ children, href }: { readonly children: React.ReactNode; readonly href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { readonly children: React.ReactNode }) => <>{children}</>,
  motion: {
    input: ({ onPaste, value }: React.InputHTMLAttributes<HTMLInputElement>) => <input onPaste={onPaste} value={value} readOnly />,
    p: "p",
    div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div {...props}>{children}</div>,
  },
}));

describe("LoginPage", () => {
  beforeEach(() => { signInMock.mockReset(); getSessionMock.mockReset().mockResolvedValue(null); pushMock.mockClear(); replaceMock.mockClear(); navigation.query = ""; navigation.status = "unauthenticated"; language.locale = "ko"; });

  it("translates the login screen when English is selected", () => {
    // Given
    language.locale = "en";
    // When
    render(<LoginPage />);
    // Then
    expect(screen.getByRole("link", { name: "Sign up" }).getAttribute("href")).toBe("/signup");
    expect(screen.getByRole("button", { name: /Continue with Google/ })).toBeTruthy();
  });

  it("links to the password help from the email form", () => {
    render(<LoginPage />);
    expect(screen.queryByRole("link", { name: "비밀번호를 잊으셨나요?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이메일로 로그인" }));
    expect(screen.getByRole("link", { name: "비밀번호를 잊으셨나요?" }).getAttribute("href")).toBe("/forgot-password");
  });

  it("preserves credentials and translates existing errors when locale changes", async () => {
    // Given
    signInMock.mockResolvedValue({ error: "CredentialsSignin" });
    const view = render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: "이메일로 로그인" }));
    const emailInput = view.container.querySelector('input[type="email"]');
    const passwordInput = view.container.querySelector('input[type="password"]');
    if (!(emailInput instanceof HTMLInputElement) || !(passwordInput instanceof HTMLInputElement)) throw new Error("Missing credentials inputs");
    fireEvent.change(emailInput, { target: { value: "test@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "keep-this-password" } });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    await waitFor(() => expect(screen.getByText("이메일 또는 비밀번호가 올바르지 않습니다.")).toBeTruthy());
    // When
    language.locale = "en";
    view.rerender(<LoginPage />);
    // Then
    expect(screen.getByText("The email or password is incorrect.")).toBeTruthy();
    expect(emailInput.value).toBe("test@example.com");
    expect(passwordInput.value).toBe("keep-this-password");
  });

  it("회원가입 링크를 첫 로그인 화면에 표시한다", () => {
    render(<LoginPage />);

    expect(screen.getByRole("link", { name: "회원가입" }).getAttribute("href")).toBe("/signup");
  });

  it("인증 직후에만 이메일을 채우고 다시 열어도 안내와 로그인 폼을 보여 준다", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
    try {
      navigation.query = "email=member%40example.com";
      const verification = render(<VerifyEmailPage />);
      await act(async () => {
        fireEvent.paste(screen.getAllByRole("textbox")[0]!, { clipboardData: { getData: () => "12345678" } });
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(1800); });
      verification.unmount();
      expect(replaceMock).toHaveBeenCalledWith("/login?verified=1");
      navigation.query = "verified=1";
      const login = render(<StrictMode><LoginPage /></StrictMode>);
      expect(screen.getByRole("status").textContent).toContain("이메일 인증이 완료되었습니다");
      expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("member@example.com");
      login.unmount();
      language.locale = "en";
      render(<LoginPage />);
      expect(screen.getByRole("status").textContent).toContain("Email verified");
      expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("");
      expect(signInMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("직접 붙인 인증 표시와 이메일로 로그인하거나 이메일을 채우지 않는다", () => {
    navigation.query = "verified=1&email=other%40example.com";
    render(<LoginPage />);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("");
    expect(screen.getByRole("button", { name: "로그인" })).toBeTruthy();
    expect(signInMock).not.toHaveBeenCalled();
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it.each(["", "/search?q=hoodie&page=2", "https://example.invalid", "//example.invalid", "/\\example.invalid"])(
    "회원가입 링크와 이메일·Google 로그인에 안전한 복귀 주소만 넘긴다 (%s)", async (callbackUrl) => {
      const query = callbackUrl.startsWith("/search") ? "callbackUrl=" + encodeURIComponent(callbackUrl) : "";
      const destination = callbackUrl
        ? "/onboarding/profile?returnTo=" + encodeURIComponent(query ? callbackUrl : "/")
        : "/onboarding/profile";
      navigation.query = callbackUrl ? new URLSearchParams({ callbackUrl }).toString() : "";
      signInMock.mockResolvedValue({ ok: true, error: null });
      render(<LoginPage />);
      expect(screen.getByRole("link", { name: "회원가입" }).getAttribute("href")).toBe(query ? "/signup?" + query : "/signup");
      fireEvent.click(screen.getByRole("button", { name: /Google로 계속하기/ }));
      expect(signInMock).toHaveBeenCalledWith("google", { callbackUrl: destination }, { prompt: "select_account" });
      fireEvent.click(screen.getByRole("button", { name: "이메일로 로그인" }));
      fireEvent.click(screen.getByRole("button", { name: "로그인" }));
      await waitFor(() => expect(pushMock).toHaveBeenCalledWith(destination));
    },
  );

  it("credentials 로그인 성공 후 checkout 복귀 경로를 온보딩에 전달한다", async () => {
    navigation.query = "callbackUrl=%2Fcheckout";
    signInMock.mockResolvedValue({ ok: true, error: null });
    render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: "이메일로 로그인" }));
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/onboarding/profile?returnTo=%2Fcheckout"));
  });

  it("이미 로그인된 사용자도 안전한 구매 복귀 경로를 유지한다", async () => {
    navigation.query = "callbackUrl=%2Fcheckout";
    navigation.status = "authenticated";
    getSessionMock.mockResolvedValue({ user: { id: "u1" } });
    render(<LoginPage />);
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/onboarding/profile?returnTo=%2Fcheckout"));
    expect(getSessionMock).toHaveBeenCalledOnce();
  });

  it("화면에는 로그인 상태가 남아 있어도 서버 확인이 비어 있으면 로그인 양식에 머문다", async () => {
    navigation.query = "callbackUrl=%2Fcheckout";
    navigation.status = "authenticated";
    getSessionMock.mockResolvedValue(null);
    render(<LoginPage />);
    await waitFor(() => expect(getSessionMock).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "이메일로 로그인" })).toBeTruthy();
  });

  it("서버 확인이 실패하면 이동하지 않고 로그인 양식에 머문다", async () => {
    navigation.query = "callbackUrl=%2Fadmin";
    navigation.status = "authenticated";
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    getSessionMock.mockRejectedValue(new TypeError("Cannot read properties of null"));
    render(<LoginPage />);
    await waitFor(() => expect(getSessionMock).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(getSessionMock).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "이메일로 로그인" })).toBeTruthy();
  });

  it("서버 확인이 끝나기 전에는 이동하지 않는다", async () => {
    navigation.status = "authenticated";
    let resolve!: (value: unknown) => void;
    getSessionMock.mockReturnValue(new Promise((done) => { resolve = done; }));
    render(<LoginPage />);
    expect(replaceMock).not.toHaveBeenCalled();
    resolve({ user: { id: "u1" } });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/onboarding/profile"));
  });

  it("로그인하지 않은 화면에서는 서버에 묻지 않는다", () => {
    render(<LoginPage />);
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/.//evil.example", "/login"])('외부 또는 로그인 순환 callbackUrl %s는 홈으로 제한한다', (callbackUrl) => {
    navigation.query = new URLSearchParams({ callbackUrl }).toString();
    render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: /Google로 계속하기/ }));
    expect(signInMock).toHaveBeenCalledWith("google", { callbackUrl: "/onboarding/profile?returnTo=%2F" }, { prompt: "select_account" });
  });

  it("Google 로그인 시 계정 선택 화면을 요청한다", () => {
    render(<LoginPage />);

    fireEvent.click(screen.getByRole("button", { name: /Google로 계속하기/ }));

    expect(signInMock).toHaveBeenCalledWith(
      "google",
      { callbackUrl: "/onboarding/profile" },
      { prompt: "select_account" },
    );
  });
});
