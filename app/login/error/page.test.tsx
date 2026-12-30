import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LoginErrorPage, { metadata } from "./page";

const { language, session, navigate, readQuery } = vi.hoisted(() => ({
  language: { locale: "ko" },
  session: vi.fn(),
  navigate: vi.fn(),
  readQuery: vi.fn(() => new URLSearchParams(window.location.search)),
}));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => language }));
vi.mock("next-auth/react", () => ({ getSession: session, useSession: session }));
vi.mock("@/auth", () => ({ auth: session }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navigate, replace: navigate, refresh: navigate }),
  redirect: navigate,
  useSearchParams: readQuery,
}));
vi.mock("next/link", () => ({
  default: ({ children, href }: { readonly children: React.ReactNode; readonly href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const queries = [
  "", "?error=", "?error=AccessDenied", "?error=Verification", "?error=Configuration",
  "?error=unknown", "?error=%3Cb%3Eprobe%3C%2Fb%3E", "?error=first&error=second",
];
const originalUrl = window.location.href;

afterEach(() => {
  window.history.replaceState(null, "", originalUrl);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("/login/error", () => {
  it("검색 결과에서 제외한다", () => {
    expect(metadata.robots).toMatchObject({ index: false });
  });

  it.each([
    {
      locale: "ko", title: "로그인을 마치지 못했습니다.", hint: "다시 시도하거나 로그인 없이 둘러보세요.",
      login: "로그인으로 돌아가기", guest: "로그인 없이 둘러보기",
    },
    {
      locale: "en", title: "We couldn’t complete your sign-in.", hint: "Try again or browse without signing in.",
      login: "Back to sign in", guest: "Browse without signing in",
    },
  ])("$locale 안내는 오류 값과 무관하며 세션 조회나 자동 이동이 없다", ({ locale, title, hint, login, guest }) => {
    language.locale = locale;
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn());
    let baseline: string | undefined;
    for (const query of queries) {
      window.history.replaceState(null, "", `/login/error${query}`);
      const view = render(<LoginErrorPage />);
      vi.advanceTimersByTime(120_000);
      const notice = within(screen.getByRole("status"));
      expect(notice.getByRole("heading", { level: 1 }).textContent).toBe(title);
      expect(notice.getByText(hint)).toBeTruthy();
      expect(notice.getAllByRole("link")).toHaveLength(2);
      expect(notice.getByRole("link", { name: login }).getAttribute("href")).toBe("/login");
      expect(notice.getByRole("link", { name: guest }).getAttribute("href")).toBe("/");
      baseline ??= view.container.innerHTML;
      expect(view.container.innerHTML).toBe(baseline);
      expect(view.container.querySelector("b")).toBeNull();
      for (const value of new URLSearchParams(query).getAll("error")) {
        if (value) expect(view.container.innerHTML).not.toContain(value);
      }
      expect(window.location.pathname + window.location.search).toBe(`/login/error${query}`);
      view.unmount();
    }
    expect(readQuery).not.toHaveBeenCalled();
    expect(session).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
