import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "./Navbar";
import { LanguageProvider } from '@/components/providers/LanguageProvider';

const { calls, signOutMock } = vi.hoisted(() => { const calls: string[] = []; return { calls, signOutMock: vi.fn(async () => { calls.push("signOut"); }) }; });
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { user: { name: "Mirim" } }, status: "authenticated" }),
  signOut: signOutMock,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/store/cart-store", () => ({ useCartStore: () => ({ toggleCart: vi.fn(), items: [] }), clearCartForSignOut: () => { calls.push("clearCart"); } }));
vi.mock("@/components/search/SearchOverlay", () => ({ SearchOverlay: () => null }));
vi.mock("@/components/cart/CartDrawer", () => ({ CartDrawer: () => null }));

describe("Navbar notification badge", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("읽지 않은 알림 수를 접근 가능한 알림 링크에 표시한다", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { items: [], nextCursor: null, unreadCount: 3 } }), { status: 200 }),
    );

    render(<LanguageProvider initialLocale="ko"><Navbar /></LanguageProvider>);

    const link = await screen.findByRole("link", { name: "알림, 읽지 않은 알림 3개" });
    expect(link.getAttribute("href")).toBe("/notifications");
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("전체 읽음 이벤트를 받으면 배지를 숨긴다", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { items: [], nextCursor: null, unreadCount: 1 } }), { status: 200 }),
    );

    render(<LanguageProvider initialLocale="ko"><Navbar /></LanguageProvider>);
    expect(await screen.findByText("1")).toBeTruthy();

    act(() => window.dispatchEvent(new Event("potata:notifications-read")));

    await waitFor(() => expect(screen.queryByText("1")).toBeNull());
    expect(screen.getByRole("link", { name: "알림" })).toBeTruthy();
  });

  it("읽지 않은 알림이 0개이면 배지를 표시하지 않는다", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { items: [], nextCursor: null, unreadCount: 0 } }), { status: 200 }),
    );

    render(<LanguageProvider initialLocale="ko"><Navbar /></LanguageProvider>);

    expect(await screen.findByRole("link", { name: "알림" })).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("Navbar sign-out", () => {
  it("로그아웃을 누르면 장바구니를 먼저 비운 뒤 로그아웃한다", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ success: true, data: { items: [], nextCursor: null, unreadCount: 0 } }), { status: 200 }));
    render(<LanguageProvider initialLocale="ko"><Navbar /></LanguageProvider>);
    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    fireEvent.click(await screen.findByRole("button", { name: "로그아웃" }));
    await waitFor(() => expect(calls).toEqual(["clearCart", "signOut"]));
  });
});
