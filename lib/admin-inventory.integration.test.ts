// @vitest-environment node
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { listAdminInventory, parseAdminInventoryQuery } from "./admin-inventory";

const run = process.env.RUN_INTEGRATION === "1";
const brand = `inventory-query-${crypto.randomUUID()}`;
const ids = [`${brand}-ties`, `${brand}-boundaries`, `${brand}-inactive`] as const;
const tieIds = Array.from({ length: 30 }, (_, index) => `${brand}-tie-${String(index).padStart(2, "0")}`);
const boundaryRows = [
  { stock: 0, isManuallySoldOut: false }, { stock: 0, isManuallySoldOut: true },
  { stock: 1, isManuallySoldOut: false }, { stock: 1, isManuallySoldOut: true },
  { stock: 3, isManuallySoldOut: false }, { stock: 3, isManuallySoldOut: true },
  { stock: 4, isManuallySoldOut: false }, { stock: 4, isManuallySoldOut: true },
] as const;
let created = false;
let baseline = "";
async function fingerprint() {
  const products = await prisma.product.findMany({ where: { NOT: { brand } }, orderBy: { id: "asc" } });
  const variants = await prisma.productVariant.findMany({ where: { product: { NOT: { brand } } }, orderBy: { id: "asc" } });
  return createHash("sha256").update(JSON.stringify({ products, variants })).digest("hex");
}
function input(value: string, query = brand) {
  return parseAdminInventoryQuery(new URLSearchParams({ q: query, ...Object.fromEntries(new URLSearchParams(value)) }));
}

beforeAll(async () => {
  if (!run) return;
  const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/potata_dev") throw new Error("Inventory query integration requires local potata_dev only.");
  baseline = await fingerprint();
  const timestamp = new Date("2026-01-01T00:00:00Z");
  await prisma.$transaction([
    prisma.product.create({ data: { id: ids[0], name: `OnlyTies-${brand}`, brand, category: "Top", price: 123, imageUrl: "", isActive: true, variants: { create: tieIds.map((id, index) => ({ id, size: `T${index}`, stock: 4, updatedAt: timestamp })) } } }),
    prisma.product.create({ data: { id: ids[1], name: `OnlyBoundaries-${brand}`, brand, category: "Top", price: 123, imageUrl: "", isActive: true, variants: { create: boundaryRows.map((row, index) => ({ ...row, id: `${brand}-boundary-${index}`, size: `B${index}`, updatedAt: timestamp })) } } }),
    prisma.product.create({ data: { id: ids[2], name: `Inactive-${brand}`, brand, category: "Top", price: 123, imageUrl: "", isActive: false, variants: { create: { size: "M", stock: 2 } } } }),
  ]);
  created = true;
});

afterAll(async () => {
  if (!run) return;
  try {
    if (created) await prisma.product.deleteMany({ where: { id: { in: [...ids] }, brand } });
    if (baseline) expect(await fingerprint()).toBe(baseline);
  } finally { await prisma.$disconnect(); }
});

describe.skipIf(!run)("real database inventory pages", () => {
  it.each([
    ["all", 38], ["low-stock", 4], ["sold-out", 1], ["manual-sold-out", 4],
  ] as const)("preserves legacy %s semantics including manual flags and active products", async (filter, total) => {
    const result = await listAdminInventory(input(`filter=${filter}`));
    expect(result.total).toBe(total);
    expect(result.items.length).toBe(Math.min(total, 25));
    expect(result.items.every((variant) => variant.product.id !== ids[2])).toBe(true);
    if (filter === "low-stock") expect(result.items.some((variant) => variant.isManuallySoldOut)).toBe(true);
    if (filter === "sold-out") expect(result.items.every((variant) => variant.stock === 0 && !variant.isManuallySoldOut)).toBe(true);
  });

  it("uses stable unique IDs for tied rows across both database pages", async () => {
    const first = await listAdminInventory(input("page=1", `OnlyTies-${brand}`));
    const second = await listAdminInventory(input("page=2", `OnlyTies-${brand}`));
    expect(first.total).toBe(30);
    expect(second.total).toBe(30);
    expect(first.items.map(({ id }) => id)).toEqual(tieIds.slice(0, 25));
    expect(second.items.map(({ id }) => id)).toEqual(tieIds.slice(25));
    expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(30);
  });

  it("supports insensitive brand and product-name searches with the same exact totals", async () => {
    const brandMatch = await listAdminInventory(input("", brand.toUpperCase()));
    const nameMatch = await listAdminInventory(input("", `onlyboundaries-${brand}`));
    expect(brandMatch.total).toBe(38);
    expect(nameMatch.total).toBe(8);
    expect(nameMatch.items.every((variant) => variant.product.id === ids[1])).toBe(true);
    expect(nameMatch.items[0]?.product).toEqual({ id: ids[1], name: `OnlyBoundaries-${brand}`, brand, imageUrl: "" });
  });

  it("keeps the exact total for a valid page beyond the matching results", async () => {
    const result = await listAdminInventory(input("page=10000&filter=low-stock"));
    expect(result).toEqual({ items: [], total: 4, page: 10000, pageSize: 25 });
  });
});
