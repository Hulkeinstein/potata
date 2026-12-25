import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import MyPage from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));
const { calls, signOutMock } = vi.hoisted(() => { const calls: string[] = []; return { calls, signOutMock: vi.fn(async () => { calls.push("signOut"); }) }; });
vi.mock("next-auth/react", () => ({ useSession: () => ({ status: "authenticated", data: { user: { id: "u1", name: "Mira", email: "mira@example.com", image: "https://storage.example/mira.png" } } }), signOut: signOutMock }));
vi.mock("@/store/cart-store", () => ({ clearCartForSignOut: () => { calls.push("clearCart"); } }));
vi.mock("next/image", () => ({ default: ({ alt, src }: { readonly alt: string; readonly src: string }) => <span role="img" aria-label={alt} data-src={src} /> }));
vi.mock("next/link", () => ({ default: ({ children, href }: { readonly children: React.ReactNode; readonly href: string }) => <a href={href}>{children}</a> }));
vi.mock("framer-motion", () => ({ motion: { div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div {...props}>{children}</div>, button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button> } }));

describe("MyPage navigation", () => {
  it("저장된 프로필 사진을 임시 캐릭터보다 우선 표시한다", () => {
    render(<MyPage />);
    expect(screen.getByRole("img", { name: "Mira" }).getAttribute("data-src")).toBe("https://storage.example/mira.png");
  });

  it("설명형 My Posts 링크를 정확히 한 번 표시한다", () => {
    render(<MyPage />);
    const link = screen.getByRole("link", { name: /My Posts/ });
    expect(link.getAttribute("href")).toBe("/mypage/posts");
    expect(screen.getAllByText("My Posts")).toHaveLength(1);
    expect(screen.getByText("Manage OOTD · reviews · Q&A")).toBeTruthy();
  });

  it("지원되는 메뉴를 실제 경로로 연결한다", () => {
    render(<MyPage />);
    expect(screen.getByRole("link", { name: /Wishlist/ }).getAttribute("href")).toBe("/liked");
    expect(screen.getByRole("link", { name: /Settings/ }).getAttribute("href")).toBe("/mypage/settings");
    expect(screen.getByRole("link", { name: /Benefits/ }).getAttribute("href")).toBe("/mypage/benefits");
  });

  it("로그아웃을 누르면 장바구니를 먼저 비운 뒤 로그아웃한다", async () => {
    render(<MyPage />);
    fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
    await waitFor(() => expect(calls).toEqual(["clearCart", "signOut"]));
  });
});
