import { LOW_STOCK_MAX, LOW_STOCK_MIN } from "@/lib/inventory-thresholds";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export const INVENTORY_FILTERS = ["all", "low-stock", "sold-out", "manual-sold-out"] as const;
export type InventoryFilter = (typeof INVENTORY_FILTERS)[number];

export type AdminInventoryQuery = { readonly filter: InventoryFilter; readonly query: string; readonly page: number; readonly pageSize: number };

const PAGE_SIZE = 25;

export function parseAdminInventoryQuery(searchParams: URLSearchParams): AdminInventoryQuery {
  const candidate = searchParams.get("filter");
  const filter = INVENTORY_FILTERS.find((value) => value === candidate) ?? "all";
  const pageValue = (searchParams.get("page") ?? "1").trim();
  const page = /^\d+$/.test(pageValue) ? Number(pageValue) : NaN;
  return { filter, query: (searchParams.get("q") ?? "").trim().slice(0, 100), page: Number.isSafeInteger(page) && page > 0 ? Math.min(page, 10000) : 1, pageSize: PAGE_SIZE };
}

export async function listAdminInventory(input: AdminInventoryQuery) {
  const conditions = {
    all: {}, "low-stock": { stock: { gte: LOW_STOCK_MIN, lte: LOW_STOCK_MAX } },
    "sold-out": { stock: 0, isManuallySoldOut: false }, "manual-sold-out": { isManuallySoldOut: true },
  } satisfies Record<InventoryFilter, Prisma.ProductVariantWhereInput>;
  const where: Prisma.ProductVariantWhereInput = {
    product: { isActive: true, ...(input.query ? { OR: [{ name: { contains: input.query, mode: "insensitive" } }, { brand: { contains: input.query, mode: "insensitive" } }] } : {}) },
    ...conditions[input.filter],
  };
  const [items, total] = await prisma.$transaction([
    prisma.productVariant.findMany({ where, include: { product: { select: { id: true, name: true, brand: true, imageUrl: true } } }, orderBy: [{ stock: "asc" }, { updatedAt: "desc" }, { id: "asc" }], skip: (input.page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.productVariant.count({ where }),
  ], { isolationLevel: "RepeatableRead" });
  return { items, total, page: input.page, pageSize: PAGE_SIZE };
}
