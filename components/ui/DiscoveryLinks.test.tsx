import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BrandsContent } from "@/app/brands/BrandsContent";
import RankingPage from "@/app/ranking/page";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { sharedMessages } from "@/lib/i18n/shared-messages";
import { getShellMessages } from "@/lib/i18n/shell-messages";
import { getAllProducts, getPopularProductIds } from "@/lib/products";
import { K_TrendSection } from "./K_TrendSection";

vi.mock("next/image", () => ({ default: ({ alt }: { readonly alt: string }) => <span role="img" aria-label={alt} /> }));
vi.mock("next/link", () => ({ default: ({ children, href }: { readonly children: React.ReactNode; readonly href: string }) => <a href={href}>{children}</a> }));

vi.mock("@/lib/products", () => ({ getAllProducts: vi.fn(), getPopularProductIds: vi.fn() }));

const product = { id: "p1", name: "Jacket", brand: "Potata", price: 100, imageUrl: "/jacket.jpg" };

describe("discovery links", () => {
  it("K-Trend 카드를 상품이 있는 분류로 연결한다", () => {
    render(<K_TrendSection />);
    expect(screen.getByRole("link", { name: /Gorpcore Essentials/ }).getAttribute("href")).toBe("/shop?category=Outer");
    for (const link of screen.getAllByRole("link")) {
      expect(link.getAttribute("href")).toMatch(/^\/shop\?category=(Outer|Top|Bottom|Dress|Acc|Shoes)$/);
    }
  });

  it.each([
    ["ko", "인기 상품", /찜 수.*조회 수.*등록일/],
    ["en", "Popular items", /wishlist.*views.*newest/i],
  ] as const)("%s 인기 상품에 정렬 기준과 순위별 상세 링크를 표시한다", async (locale, title, note) => {
    const expensive = { ...product, id: "p2", name: "Coat", price: 500 };
    const added = { ...product, id: "p3", name: "Shirt", price: 300 };
    const catalog = [expensive, added, product];
    vi.mocked(getAllProducts).mockResolvedValueOnce(catalog);
    vi.mocked(getPopularProductIds).mockResolvedValueOnce(["removed", "p1", "p2"]);
    render(<LanguageProvider initialLocale={locale}>{await RankingPage()}</LanguageProvider>);
    expect(catalog.map((item) => item.id)).toEqual(["p2", "p3", "p1"]);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/product/p1", "/product/p2", "/product/p3",
    ]);
    expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    expect(sharedMessages[locale].ranking).toBe(title);
    expect(sharedMessages[locale].bestSellers).toBe(title);
    expect(getShellMessages(locale).ranking).toBe(title);
    expect(screen.getByText(note)).toBeTruthy();
    expect(screen.queryAllByText(/^(HOT|인기|Updated|업데이트)$/)).toHaveLength(0);
    expect(screen.getByRole("link", { name: /Jacket/ }).getAttribute("href")).toBe("/product/p1");
    expect(screen.queryByText("+", { exact: true })).toBeNull();
  });

  it("draggable 브랜드 카드에서는 명시 CTA만 검색 route로 연결한다", () => {
    render(<BrandsContent products={[product, { ...product, id: "p2", name: "Coat", brand: "Yosemite" }] as never} />);
    const brandLinks = screen.getAllByRole("link", { name: "View brand products" });
    // 회전 목록은 같은 카드를 세 번 그린다. 상품이 있는 YOSEMITE만 링크를 갖는다
    expect(brandLinks.map((link) => link.getAttribute("href"))).toEqual(Array(3).fill("/search?q=YOSEMITE"));
    expect(screen.getByRole("link", { name: /Jacket/ }).getAttribute("href")).toBe("/product/p1");
  });
});
