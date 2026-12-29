import { notFound } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import * as page from "./page";

vi.mock("@/lib/products", () => ({ getProductById: vi.fn().mockResolvedValue(null) }));
vi.mock("@/components/product/ProductDetailClient", () => ({ ProductDetailClient: () => null }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  }),
}));

describe("상품 상세 페이지", () => {
  it("요청마다 화면을 그린다", () => {
    expect(page).toHaveProperty("dynamic", "force-dynamic");
  });

  it.each(["generateStaticParams", "revalidate", "dynamicParams"])("%s를 내보내지 않는다", (key) => {
    expect(page).not.toHaveProperty(key);
  });

  it("상품이 없으면 notFound를 호출해 렌더링을 중단한다", async () => {
    const params = Promise.resolve({ id: "no-such-product" });
    await expect(page.default({ params })).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(notFound).toHaveBeenCalledOnce();
  });
});
