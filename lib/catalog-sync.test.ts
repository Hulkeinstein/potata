// @vitest-environment node
import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MedusaCatalogProduct, MedusaCatalogResult } from "./medusa-catalog";
import type { CopyProduct } from "./catalog-sync-plan";

const mocks = vi.hoisted(() => ({
  calls: [] as string[],
  locked: true,
  activeOrder: null as { id: string } | null,
  copy: [] as unknown[],
  catalog: null as unknown,
  readConfig: null as unknown,
  options: null as unknown,
  writes: [] as { name: string; args: unknown }[],
  failOn: null as string | null,
}));

vi.mock("./medusa-catalog", () => ({
  readMedusaCatalog: vi.fn(async (config: unknown) => {
    mocks.calls.push("medusa");
    mocks.readConfig = config;
    return mocks.catalog;
  }),
}));
vi.mock("@/lib/prisma", () => {
  const write = (name: string) => async (args: unknown) => {
    mocks.calls.push(name);
    if (mocks.failOn === name) throw new Error("write failed");
    mocks.writes.push({ name, args });
  };
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray) => {
      mocks.calls.push(sql.join("?").includes("pg_try_advisory_xact_lock") ? "lock" : "sql");
      return [{ locked: mocks.locked }];
    },
    $executeRaw: async (sql: TemplateStringsArray, json: string) =>
      write(sql.join("?").includes('UPDATE "ProductVariant"') ? "variant.update" : "product.update")(JSON.parse(json)),
    order: { findFirst: async () => (mocks.calls.push("orders"), mocks.activeOrder) },
    product: {
      findMany: async () => (mocks.calls.push("copy"), mocks.copy),
      createMany: write("product.createMany"),
      updateMany: write("product.updateMany"),
    },
    productVariant: { createMany: write("variant.createMany") },
  };
  return {
    prisma: {
      $transaction: async (run: (client: typeof tx) => Promise<unknown>, options: unknown) => {
        mocks.calls.push("begin");
        mocks.options = options;
        return run(tx);
      },
    },
  };
});

import { syncCatalog } from "./catalog-sync";

const source = {
  connection: { baseUrl: "https://shop.example.com", publishableKey: "pk", regionId: "reg" },
  isImageAllowed: () => true,
};
const GUIDE = { version: 1, measurementType: "garment", unit: "cm", columns: [], rows: [] } as const;
const values = {
  name: "Coat",
  price: 719,
  brand: "Brand",
  category: "Outer",
  description: null,
  descriptionKo: null,
  descriptionEn: null,
  originalPrice: null,
  discountRate: null,
  tags: [],
  sizeGuide: null,
  imageUrl: "/products/a.png",
  images: [],
  sizes: ["S"],
  colors: [],
} as const;
const product = (externalId: string, over: Partial<MedusaCatalogProduct> = {}): MedusaCatalogProduct => ({
  externalId,
  ...values,
  variants: [{ variantId: "v", size: "S", color: "", stock: 7, isManuallySoldOut: false }],
  ...over,
});
const copy = (id: string, over: Partial<CopyProduct> = {}): CopyProduct => ({
  id,
  ...values,
  isActive: true,
  variants: [{ id: `row-${id}`, size: "S", color: "", stock: 7, isManuallySoldOut: false }],
  ...over,
});
const catalog = (...products: MedusaCatalogProduct[]): MedusaCatalogResult => ({ ok: true, value: { products, skipped: [] } });

beforeEach(() => {
  Object.assign(mocks, { calls: [], locked: true, activeOrder: null, copy: [], catalog: catalog(), writes: [], failOn: null });
  vi.stubEnv("COMMERCE_ORDERS_ENABLED", "");
  vi.stubEnv("COMMERCE_SCHEMA_READY", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("syncCatalog", () => {
  it("locks before it reads, and reads before it writes", async () => {
    Object.assign(mocks, { copy: [copy("1"), copy("gone")], catalog: catalog(product("1", { price: 800 }), product("2")) });
    const result = await syncCatalog(source, "sync");
    expect(mocks.calls.slice(0, 4)).toEqual(["begin", "lock", "medusa", "copy"]);
    expect(result).toEqual({
      ok: true,
      value: {
        created: 1,
        updated: 1,
        hidden: 1,
        skipped: [],
        stop: null,
        refresh: ["1", "2", "gone"],
        visibilityChanged: true,
      },
    });
    expect(mocks.writes).toEqual([
      { name: "product.createMany", args: { data: [{ ...values, id: "2", sizeGuide: Prisma.DbNull }] } },
      { name: "product.update", args: [{ id: "1", data: { price: 800 } }] },
      { name: "variant.createMany", args: { data: [{ productId: "2", size: "S", color: "", stock: 7, isManuallySoldOut: false }] } },
      { name: "product.updateMany", args: { where: { id: { in: ["gone"] } }, data: { isActive: false } } },
    ]);
  });

  it("counts a product once when both its price and stock changed", async () => {
    const changed = product("1", { price: 800, variants: [{ variantId: "v", size: "S", color: "", stock: 1, isManuallySoldOut: false }] });
    Object.assign(mocks, { copy: [copy("1")], catalog: catalog(changed) });
    expect(await syncCatalog(source, "sync")).toMatchObject({ ok: true, value: { created: 0, updated: 1, hidden: 0 } });
    expect(mocks.writes).toContainEqual({ name: "variant.update", args: [{ id: "row-1", stock: 1 }] });
  });

  // 한 줄씩 쓰면 서버와 DB 사이의 왕복이 상품 수만큼 쌓여 시간 제한을 넘는다.
  it("writes once per kind however many products changed", async () => {
    const ids = Array.from({ length: 30 }, (_, index) => `${index + 1}`);
    const variants = [{ variantId: "v", size: "S", color: "", stock: 1, isManuallySoldOut: false }];
    mocks.copy = ids.slice(0, 20).map((id) => copy(id));
    mocks.catalog = catalog(...ids.map((id) => product(id, { price: 800, variants })));
    expect(await syncCatalog(source, "sync")).toMatchObject({ ok: true, value: { created: 10, updated: 20 } });
    expect(mocks.writes.map(({ name }) => name)).toEqual(["product.createMany", "product.update", "variant.createMany", "variant.update"]);
  });

  it("clears a size guide with the empty value of the database", async () => {
    Object.assign(mocks, { copy: [copy("1", { sizeGuide: GUIDE })], catalog: catalog(product("1")) });
    await syncCatalog(source, "sync");
    expect(mocks.writes).toEqual([{ name: "product.update", args: [{ id: "1", data: { sizeGuide: null } }] }]);
  });

  it("passes the limits for the transaction and the read", async () => {
    await syncCatalog(source, "sync");
    expect(mocks.options).toEqual({ timeout: 20_000, maxWait: 2_000, isolationLevel: "ReadCommitted" });
    expect(mocks.readConfig).toEqual({ ...source.connection, timeoutMs: 8_000 });
  });

  it("does not ask Medusa when another sync holds the lock", async () => {
    mocks.locked = false;
    expect(await syncCatalog(source, "sync")).toEqual({ ok: false, error: { kind: "busy" } });
    expect(mocks.calls).toEqual(["begin", "lock"]);
  });

  it.each([{ kind: "unavailable" }, { kind: "timeout" }, { kind: "invalid-response" }, { kind: "http", status: 401 }] as const)(
    "passes on the read error %j without writing",
    async (cause) => {
      Object.assign(mocks, { copy: [copy("1")], catalog: { ok: false, error: cause } });
      expect(await syncCatalog(source, "allow-empty")).toEqual({ ok: false, error: { kind: "medusa", cause } });
      expect(mocks.writes).toEqual([]);
    },
  );

  it("writes nothing when nothing changed", async () => {
    Object.assign(mocks, { copy: [copy("1")], catalog: catalog(product("1")) });
    expect(await syncCatalog(source, "sync")).toMatchObject({ ok: true, value: { created: 0, updated: 0, hidden: 0, refresh: [] } });
    expect(mocks.writes).toEqual([]);
  });

  it("only counts in check mode, even when the result needs a review", async () => {
    mocks.copy = [copy("1"), copy("2")];
    expect(await syncCatalog(source, "check")).toMatchObject({ ok: true, value: { hidden: 2, stop: "all-products-gone" } });
    expect(mocks.writes).toEqual([]);
  });

  it("stops for a review unless it is allowed", async () => {
    mocks.copy = [copy("1")];
    expect(await syncCatalog(source, "sync")).toEqual({
      ok: false,
      error: { kind: "needs-review", stop: "all-products-gone", created: 0, updated: 0, hidden: 1 },
    });
    expect(mocks.writes).toEqual([]);
    expect(await syncCatalog(source, "allow-empty")).toMatchObject({ ok: true, value: { hidden: 1 } });
    expect(mocks.writes).toHaveLength(1);
  });

  describe.each(["sync", "check", "allow-empty"] as const)("while orders are open (%s)", (mode) => {
    it("does not even start", async () => {
      vi.stubEnv("COMMERCE_ORDERS_ENABLED", "true");
      expect(await syncCatalog(source, mode)).toEqual({ ok: false, error: { kind: "orders-active" } });
      expect(mocks.calls).toEqual([]);
    });

    it("stops at an active reservation before asking Medusa", async () => {
      vi.stubEnv("COMMERCE_SCHEMA_READY", "true");
      mocks.activeOrder = { id: "order" };
      expect(await syncCatalog(source, mode)).toEqual({ ok: false, error: { kind: "orders-active" } });
      expect(mocks.calls).toEqual(["begin", "lock", "orders"]);
    });
  });

  it("does not look for reservations before the database has them", async () => {
    await syncCatalog(source, "sync");
    expect(mocks.calls).not.toContain("orders");
  });

  it.each(["product.createMany", "product.update", "variant.createMany", "product.updateMany"])("throws when %s fails", async (name) => {
    Object.assign(mocks, {
      copy: [copy("1"), copy("gone")],
      catalog: catalog(product("1", { price: 800 }), product("2")),
      failOn: name,
    });
    await expect(syncCatalog(source, "sync")).rejects.toThrow("write failed");
  });
});
