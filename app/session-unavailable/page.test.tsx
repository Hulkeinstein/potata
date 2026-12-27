import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const language = vi.hoisted(() => ({ locale: "ko" }));
const reloadPage = vi.hoisted(() => vi.fn());
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => language }));
vi.mock("@/lib/reload-page", () => ({ reloadPage }));
vi.mock("next/link", () => ({ default: ({ children, href }: { readonly children: React.ReactNode; readonly href: string }) => <a href={href}>{children}</a> }));

import SessionUnavailablePage from "./page";

const fetchMock = vi.fn();
beforeEach(() => { language.locale = "ko"; reloadPage.mockClear(); fetchMock.mockClear(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("/session-unavailable", () => {
  it("한국어로 안내하고 새로고침과 홈 링크를 둔다", () => {
    render(<SessionUnavailablePage />);
    expect(screen.getByRole("heading").textContent).toBe("로그인 상태를 잠시 확인하지 못했습니다");
    expect(screen.getByText(/잠시 후 다시 시도해 주세요/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "홈으로" }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("link", { name: /로그인/ })).toBeNull();
  });

  it("영어로 안내한다", () => {
    language.locale = "en";
    render(<SessionUnavailablePage />);
    expect(screen.getByRole("heading").textContent).toBe("We couldn't check your sign-in for a moment");
    expect(screen.getByRole("button", { name: "Try Again" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go Home" }).getAttribute("href")).toBe("/");
  });

  it("다시 시도를 누르면 화면을 새로고침한다", () => {
    render(<SessionUnavailablePage />);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(reloadPage).toHaveBeenCalledOnce();
  });

  it("누르지 않으면 저절로 다시 요청하지 않는다", () => {
    vi.useFakeTimers();
    render(<SessionUnavailablePage />);
    vi.advanceTimersByTime(120_000);
    expect(reloadPage).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
