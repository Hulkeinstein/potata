import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CartDrawer } from "./CartDrawer";
import { LanguageProvider } from "@/components/providers/LanguageProvider";

const closeCart = vi.hoisted(() => vi.fn());
const cartItems = vi.hoisted(() => ({ items: [] as import("@/types").CartItem[] }));

vi.mock("@/store/cart-store", () => ({
  useCartStore: () => ({
    items: cartItems.items,
    isOpen: true,
    closeCart,
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
    totalItems: () => 0,
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ children, href, onClick }: { readonly children: React.ReactNode; readonly href: string; readonly onClick?: () => void }) => (
    <a href={href} onClick={onClick}>{children}</a>
  ),
}));
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { readonly children: React.ReactNode }) => <>{children}</>,
  motion: { div: ({ children }: { readonly children: React.ReactNode }) => <div>{children}</div> },
}));

describe("CartDrawer empty state", () => {
  beforeEach(() => { cartItems.items = []; closeCart.mockClear(); });

  it("이미 재고 수량만큼 담긴 옵션은 drawer에서 더 늘릴 수 없다", () => {
    cartItems.items = [{ product: { id: "p1", name: "Jacket", brand: "Potata", price: 120, imageUrl: "/jacket.jpg", category: "Outer", variants: [{ id: "v1", size: "S", color: "Black", stock: 2, isManuallySoldOut: false }] }, quantity: 2, size: "S", color: "Black" } as import("@/types").CartItem];
    render(<CartDrawer />);
    expect(screen.getByRole("button", { name: "Increase quantity" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Decrease quantity" }).hasAttribute("disabled")).toBe(false);
  });
  it.each([
    ["재고가 넉넉한 옵션", [{ id: "v1", size: "S", color: "Black", stock: 30, isManuallySoldOut: false }]],
    ["옵션 정보가 없는 상품", undefined],
  ])("%s도 5개까지만 늘릴 수 있다", (_name, variants) => {
    const item = (quantity: number) => ({ product: { id: "p1", name: "Jacket", brand: "Potata", price: 120, imageUrl: "/jacket.jpg", category: "Outer", variants }, quantity, size: "S", color: "Black" }) as import("@/types").CartItem;
    const increase = () => screen.getByRole("button", { name: "Increase quantity" }).hasAttribute("disabled");
    cartItems.items = [item(4)];
    const view = render(<CartDrawer />);
    expect(increase()).toBe(false);
    cartItems.items = [item(5)];
    view.unmount();
    render(<CartDrawer />);
    expect(increase()).toBe(true);
  });
  it.each([[499, "AED 529", "AED 30"], [500, "AED 500", "Free"], [501, "AED 501", "Free"]])(
    "shows the inclusive shipping boundary for subtotal %s", (price, total, shipping) => {
      cartItems.items = [{ product: { id: "p1", name: "Jacket", brand: "Potata", price, imageUrl: "/jacket.jpg", category: "Outer" }, quantity: 1 } as import("@/types").CartItem];
      render(<CartDrawer />);
      expect(screen.getAllByText(total).length).toBeGreaterThan(0);
      expect(screen.getByText(shipping)).toBeTruthy();
      expect(screen.getByText(/Free shipping on orders of AED 500 or more/)).toBeTruthy();
    },
  );
  it("shows Korean cart actions when Korean is selected", () => {
    render(<LanguageProvider initialLocale="ko"><CartDrawer /></LanguageProvider>);
    expect(screen.getByRole("heading", { name: "장바구니" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "쇼핑 시작하기" }).getAttribute("href")).toBe("/shop");
    expect(screen.getByRole("button", { name: "장바구니 닫기" })).toBeTruthy();
  });
  it("Start Shopping이 drawer를 닫고 실제 Shop route로 이동한다", () => {
    render(<CartDrawer />);
    const link = screen.getByRole("link", { name: "Start Shopping" });
    expect(link.getAttribute("href")).toBe("/shop");
    fireEvent.click(link);
    expect(closeCart).toHaveBeenCalledTimes(1);
  });
});
