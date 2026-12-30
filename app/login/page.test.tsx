import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
    div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div {...props}>{children}</div>,
  },
}));

describe("LoginPage", () => {
  beforeEach(() => { signInMock.mockReset(); getSessionMock.mockReset().mockResolvedValue(null); pushMock.mockClear(); replaceMock.mockClear(); navigation.query = ""; navigation.status = "unauthenticated"; language.locale = "ko"; });

  it.each([
    ["ko", "로그인을 마치지 못했습니다.", "이메일로 로그인", "닫기"],
    ["en", "We couldn’t complete your sign-in.", "Sign in with email", "Close"],
  ])("%s에서 이메일 양식을 열고 닫아도 공용 안내만 한 번 표시한다", (locale, title, open, close) => {
    language.locale = locale;
    navigation.query = "error=OAuthCallbackError";
    const view = render(<LoginPage />);
    function expectNotice() {
      expect(screen.getByText(title)).toBeTruthy();
      expect(view.container.innerHTML).not.toContain("OAuthCallbackError");
    }
    expectNotice();
    fireEvent.click(screen.getByRole("button", { name: open }));
    expectNotice();
    fireEvent.click(screen.getByRole("button", { name: close }));
    expectNotice();
  });

  it.each(["", "error="])("오류 값이 없으면 공용 안내를 표시하지 않는다 (%s)", (query) => {
    navigation.query = query;
    render(<LoginPage />);
    expect(screen.queryByText("로그인을 마치지 못했습니다.")).toBeNull();
  });

  it("이메일 실패 후 언어를 바꿔도 이메일 오류만 표시한다", async () => {
    navigation.query = "error=OAuthCallbackError";
    signInMock.mockResolvedValue({ error: "CredentialsSignin" });
    const view = render(<LoginPage />);
    fireEvent.click(screen.getByRole("button", { name: "이메일로 로그인" }));
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));
    expect(await screen.findByText("이메일 또는 비밀번호가 올바르지 않습니다.")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    language.locale = "en";
    view.rerender(<LoginPage />);
    expect(screen.getByText("The email or password is incorrect.")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(view.container.innerHTML).not.toContain("OAuthCallbackError");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("We couldn’t complete your sign-in.")).toBeTruthy();
  });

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
