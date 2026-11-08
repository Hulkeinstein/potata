import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ findMany: vi.fn(), count: vi.fn(), transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { productVariant: { findMany: mocks.findMany, count: mocks.count }, $transaction: mocks.transaction } }));
import { listAdminInventory, parseAdminInventoryQuery } from "./admin-inventory";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findMany.mockResolvedValue([]);
  mocks.count.mockResolvedValue(34);
  mocks.transaction.mockImplementation((queries) => Promise.all(queries));
});

describe("database inventory pages", () => {
  it.each([
    ["all", {}], ["low-stock", { stock: { gte: 1, lte: 3 } }],
    ["sold-out", { stock: 0, isManuallySoldOut: false }], ["manual-sold-out", { isManuallySoldOut: true }],
  ] as const)("applies %s with the same active-product search to the page and total", async (filter, condition) => {
    const input = parseAdminInventoryQuery(new URLSearchParams({ filter: String(filter), q: "Seoul", page: "2" }));
    const result = await listAdminInventory(input);
    const where = { product: { isActive: true, OR: [{ name: { contains: "Seoul", mode: "insensitive" } }, { brand: { contains: "Seoul", mode: "insensitive" } }] }, ...condition };
    expect(mocks.findMany).toHaveBeenCalledWith({ where, include: { product: { select: { id: true, name: true, brand: true, imageUrl: true } } }, orderBy: [{ stock: "asc" }, { updatedAt: "desc" }, { id: "asc" }], skip: 25, take: 25 });
    expect(mocks.count).toHaveBeenCalledWith({ where });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Array), { isolationLevel: "RepeatableRead" });
    expect(result).toEqual({ items: [], total: 34, page: 2, pageSize: 25 });
  });

  it("propagates database errors instead of inventing an empty inventory", async () => {
    mocks.transaction.mockRejectedValue(new Error("database unavailable"));
    await expect(listAdminInventory(parseAdminInventoryQuery(new URLSearchParams()))).rejects.toThrow("database unavailable");
  });
});
