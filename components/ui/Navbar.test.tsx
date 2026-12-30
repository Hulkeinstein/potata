import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Navbar } from "./Navbar";
import { LanguageProvider } from '@/components/providers/LanguageProvider';

const { calls, signOutMock } = vi.hoisted(() => { const calls: string[] = []; return { calls, signOutMock: vi.fn(async () => { calls.push("signOut"); }) }; });
const push = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ status: "authenticated" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: session.status === "authenticated" ? { user: { name: "Mirim" } } : null, status: session.status }),
  signOut: signOutMock,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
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

describe("Navbar 로그인", () => {
  afterEach(() => {
    session.status = "authenticated";
    push.mockClear();
    window.history.replaceState(null, "", "/");
  });

  it.each([
    ["/", "/login"],
    ["/search?q=hoodie&page=2", "/login?callbackUrl=%2Fsearch%3Fq%3Dhoodie%26page%3D2"],
    ["/verify-email?email=guest%40example.com&callbackUrl=%2Fshop", "/login?callbackUrl=%2Fshop"],
  ])("%s에서 프로필 링크와 모바일 로그인 버튼이 같은 주소로 보낸다", (path, expected) => {
    session.status = "unauthenticated";
    window.history.replaceState(null, "", path);
    render(<Navbar />);
    expect(screen.getByRole("link", { name: "User profile" }).getAttribute("href")).toBe(expected);
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    fireEvent.click(screen.getByRole("button", { name: "Login" }));
    expect(push).toHaveBeenCalledWith(expected);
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
