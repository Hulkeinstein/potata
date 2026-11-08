import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock("@/lib/admin-inventory", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/admin-inventory")>(), listAdminInventory: mocks.list }));
vi.mock("@/components/admin/AdminInventoryAdjustmentPanel", () => ({ AdminInventoryAdjustmentPanel: () => <div>기존 조정 패널</div> }));
import Page from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockImplementation(async (input) => ({ items: [], total: 60, page: input.page, pageSize: 25 }));
});

describe("normalized inventory screen", () => {
  it("shows and carries the exact bounded search used for the database", async () => {
    const query = "가".repeat(100);
    render(await Page({ searchParams: Promise.resolve({ q: `  ${query}더긴검색어  `, filter: "low-stock", page: "2" }) }));
    expect(mocks.list).toHaveBeenCalledWith({ query, filter: "low-stock", page: 2, pageSize: 25 });
    expect(screen.getByLabelText("상품 또는 브랜드 검색").getAttribute("value")).toBe(query);
    expect(screen.getByText(`현재 조건: 검색 “${query}” · 저재고`)).toBeTruthy();
    const next = new URL(screen.getByRole("link", { name: "다음" }).getAttribute("href") ?? "", "http://localhost");
    expect(next.searchParams.get("q")).toBe(query);
    expect(next.searchParams.get("filter")).toBe("low-stock");
    expect(next.searchParams.get("page")).toBe("3");
  });

  it("uses a safe fallback filter and first page for malformed URL values", async () => {
    render(await Page({ searchParams: Promise.resolve({ filter: "unknown", page: "2junk" }) }));
    expect(mocks.list).toHaveBeenCalledWith({ query: "", filter: "all", page: 1, pageSize: 25 });
    expect(screen.getByText("전체 목록")).toBeTruthy();
    expect(screen.getByRole("link", { name: "다음" }).getAttribute("href")).toBe("/admin/inventory?filter=all&page=2");
  });
});
