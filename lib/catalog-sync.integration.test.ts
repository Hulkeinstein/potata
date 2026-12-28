// @vitest-environment node
/** 이 PC의 시험 DB(potata_sync_test)에만 쓰고, 이 PC에서 켠 시험용 Medusa에서 읽기만 한다. */
import type { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MedusaCatalogProduct, MedusaCatalogResult } from "./medusa-catalog";

const { read, revalidateTag, revalidatePath } = vi.hoisted(() => ({
  read: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidateTag, revalidatePath }));
vi.mock("./medusa-catalog", () => ({ readMedusaCatalog: read }));

import { POST } from "@/app/api/catalog/sync/route";
import { prisma } from "@/lib/prisma";

const enabled = process.env.RUN_CATALOG_SYNC_INTEGRATION === "1";

function readSettings() {
  const names = ["MEDUSA_TEST_URL", "MEDUSA_TEST_PUBLISHABLE_KEY", "MEDUSA_TEST_REGION_ID", "DATABASE_URL"] as const;
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0) throw new Error(`Missing environment values: ${missing.join(", ")}`);
  const [medusaUrl, publishableKey, regionId, databaseUrl] = names.map((name) => process.env[name] as string);
  if (new URL(medusaUrl).hostname !== "127.0.0.1") throw new Error("MEDUSA_TEST_URL must point to 127.0.0.1.");
  const { hostname, port, pathname } = new URL(databaseUrl);
  if (hostname !== "127.0.0.1" || port !== "15461" || pathname !== "/potata_sync_test") {
    throw new Error("DATABASE_URL must point to 127.0.0.1:15461/potata_sync_test.");
  }
  return {
    CATALOG_SOURCE: "medusa",
    MEDUSA_URL: medusaUrl,
    MEDUSA_PUBLISHABLE_KEY: publishableKey,
    MEDUSA_REGION_ID: regionId,
    CATALOG_SYNC_SECRET: "integration-only-secret-0123456789",
    CATALOG_IMAGE_BASE_URL: "",
    COMMERCE_ORDERS_ENABLED: "",
    COMMERCE_SCHEMA_READY: "true",
  };
}
const settings = enabled ? readSettings() : null;

const USER_ID = "it-sync-user";
const EXTRA_ID = "it-sync-extra";
const TEST_SIZES = ["IT-0", "IT-3", "IT-GONE"];

describe.skipIf(!enabled)("catalog sync with a real database and Medusa", async () => {
  const { readMedusaCatalog } = await vi.importActual<typeof import("./medusa-catalog")>("./medusa-catalog");

  async function sync(mode = "") {
    const request = new Request(`http://localhost/api/catalog/sync${mode && `?mode=${mode}`}`, {
      method: "POST",
      headers: { authorization: `Bearer ${settings!.CATALOG_SYNC_SECRET}` },
    });
    const response = await POST(request as NextRequest);
    return { status: response.status, body: await response.json() };
  }

  /** Medusa의 진짜 응답을 받아 일부만 바꿔 돌려준다. Medusa의 자료는 바뀌지 않는다. */
  const change = (edit: (products: MedusaCatalogProduct[]) => MedusaCatalogProduct[]) =>
    async (config: Parameters<typeof readMedusaCatalog>[0]): Promise<MedusaCatalogResult> => {
      const result = await readMedusaCatalog(config);
      return result.ok ? { ok: true, value: { ...result.value, products: edit([...result.value.products]) } } : result;
    };
  const edit = (id: string, values: (product: MedusaCatalogProduct) => Partial<MedusaCatalogProduct>) =>
    change((products) => products.map((product) => (product.externalId === id ? { ...product, ...values(product) } : product)));
  const withoutStock = change((products) =>
    products.map((product) => ({ ...product, variants: product.variants.map((variant) => ({ ...variant, stock: 0 })) })),
  );

  const snapshot = () => prisma.product.findMany({ orderBy: { id: "asc" }, include: { variants: { orderBy: { id: "asc" } } } });
  const find = (id: string) => prisma.product.findUniqueOrThrow({ where: { id }, include: { variants: true } });
  const addExtraProduct = () =>
    prisma.product.create({
      data: { id: EXTRA_ID, name: "Extra", brand: "IT", price: 1, imageUrl: "/products/it.png", category: "Outer" },
    });

  /** 이 시험이 만든 행만 지운다. */
  async function cleanUp() {
    await prisma.user.deleteMany({ where: { id: USER_ID } });
    await prisma.product.deleteMany({ where: { id: EXTRA_ID } });
    await prisma.productVariant.deleteMany({ where: { size: { in: TEST_SIZES } } });
  }

  beforeEach(async () => {
    for (const [name, value] of Object.entries(settings!)) vi.stubEnv(name, value);
    for (const level of ["info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
    await cleanUp();
    read.mockReset().mockImplementation(readMedusaCatalog);
    expect((await sync()).status).toBe(200);
    revalidateTag.mockReset();
    revalidatePath.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("copies every value of the 9 products and 40 options", async () => {
    // 이미 맞는 사본만 보면 갱신이 일을 했는지 알 수 없으므로 먼저 어긋나게 만든다.
    await prisma.product.updateMany({ data: { name: "x", price: 1, sizes: [], images: [], isActive: false } });
    await prisma.productVariant.updateMany({ data: { stock: 1, isManuallySoldOut: true } });
    expect((await sync()).status).toBe(200);

    const medusa = await readMedusaCatalog({
      baseUrl: settings!.MEDUSA_URL,
      publishableKey: settings!.MEDUSA_PUBLISHABLE_KEY,
      regionId: settings!.MEDUSA_REGION_ID,
      timeoutMs: 15_000,
    });
    if (!medusa.ok) throw new Error(medusa.error.kind);
    const options = (rows: readonly { size: string; color: string; stock: number; isManuallySoldOut: boolean }[]) =>
      rows.map(({ size, color, stock, isManuallySoldOut }) => JSON.stringify([size, color, stock, isManuallySoldOut])).sort();
    const rows = await snapshot();
    expect(rows).toHaveLength(9);
    expect(rows.flatMap(({ variants }) => variants)).toHaveLength(40);
    for (const { externalId, variants, ...values } of medusa.value.products) {
      const row = rows.find(({ id }) => id === externalId);
      expect(row).toMatchObject({ ...values, isActive: true });
      expect(options(row!.variants)).toEqual(options(variants));
    }
  });

  it("writes nothing the second time", async () => {
    const before = await snapshot();
    expect((await sync()).body.data).toMatchObject({ created: 0, updated: 0, hidden: 0 });
    expect(await snapshot()).toEqual(before);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("never lets an old read overwrite a newer one", async () => {
    let started = () => {};
    let release = () => {};
    const hasStarted = new Promise<void>((resolve) => (started = resolve));
    const isReleased = new Promise<void>((resolve) => (release = resolve));
    read.mockImplementationOnce(async (config) => {
      const old = await edit("1", () => ({ price: 111 }))(config);
      started();
      await isReleased;
      return old;
    });
    const first = sync();
    await hasStarted;
    // 첫 갱신이 옛 값을 읽은 뒤에 Medusa의 값이 바뀌었다.
    read.mockImplementation(edit("1", () => ({ price: 222 })));
    try {
      expect(await sync()).toMatchObject({ status: 503, body: { code: "SYNC_BUSY" } });
    } finally {
      release();
    }
    expect((await first).status).toBe(200);
    expect((await sync()).status).toBe(200);
    expect((await find("1")).price).toBe(222);
  });

  it("keeps everything when the last product cannot be saved, and frees the lock", async () => {
    const before = await snapshot();
    const last = before.at(-1)!.id;
    read.mockImplementation(
      change((products) => products.map((product) => ({ ...product, price: product.externalId === last ? 3_000_000_000 : 5 }))),
    );
    expect((await sync()).status).toBe(500);
    expect(await snapshot()).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
    read.mockImplementation(readMedusaCatalog);
    expect((await sync()).status).toBe(200);
  });

  it("hides a product Medusa does not have and keeps what customers left on it", async () => {
    await addExtraProduct();
    await prisma.user.create({
      data: {
        id: USER_ID,
        email: "it-sync@example.com",
        name: "IT",
        reviews: { create: { productId: EXTRA_ID, rating: 5 } },
        wishlistItems: { create: { productId: EXTRA_ID } },
        questions: { create: { productId: EXTRA_ID, content: "?" } },
      },
    });
    expect((await sync()).body.data.hidden).toBe(1);
    expect((await find(EXTRA_ID)).isActive).toBe(false);
    const where = { productId: EXTRA_ID };
    const left = [prisma.review.count({ where }), prisma.wishlistItem.count({ where }), prisma.question.count({ where })];
    expect(await Promise.all(left)).toEqual([1, 1, 1]);
    expect(revalidatePath.mock.calls).toEqual([[`/product/${EXTRA_ID}`]]);
  });

  it("creates a product with its options, and saves and clears a size guide", async () => {
    const sizeGuide = {
      version: 1,
      measurementType: "garment",
      unit: "cm",
      columns: [{ key: "chest", label: "Chest" }, { key: "length", label: "Length" }],
      rows: [{ size: "S", measurements: { chest: 50, length: 68 } }],
    } as const;
    const withExtra = (guide: typeof sizeGuide | null) =>
      change((products) => {
        const [first] = products;
        const variants = [0, 3].map((stock) => ({ ...first.variants[0], variantId: `it-${stock}`, size: `IT-${stock}`, stock }));
        return [...products, { ...first, externalId: EXTRA_ID, sizeGuide: guide, variants }];
      });
    read.mockImplementation(withExtra(sizeGuide));
    expect((await sync()).body.data).toMatchObject({ created: 1, updated: 0, hidden: 0 });
    const created = await find(EXTRA_ID);
    expect(created).toMatchObject({ isActive: true, sizeGuide });
    expect(created.variants.map(({ size, stock }) => [size, stock]).sort()).toEqual([["IT-0", 0], ["IT-3", 3]]);
    expect((await sync()).body.data).toMatchObject({ created: 0, updated: 0 });

    read.mockImplementation(withExtra(null));
    expect((await sync()).body.data).toMatchObject({ created: 0, updated: 1 });
    expect((await find(EXTRA_ID)).sizeGuide).toBeNull();
    expect((await sync()).body.data).toMatchObject({ created: 0, updated: 0 });
  });

  it("saves every kind of value of several products at once, and the empty ones", async () => {
    const full = {
      name: "이름 'q' \"d\" \\", brand: "B", price: 777, originalPrice: 999, discountRate: 0, category: "Shoes", description: "줄\n바꿈",
      descriptionKo: "한글", descriptionEn: "EN", tags: ["a,b", "{c}", ""],
    } as const;
    const empty = { originalPrice: null, discountRate: null, description: null, descriptionKo: null, descriptionEn: null, tags: [] };
    const soldOut = ({ variants }: MedusaCatalogProduct) => variants.map((variant, index) => ({ ...variant, stock: index, isManuallySoldOut: index === 0 }));
    read.mockImplementation(change((products) => products.map((product) =>
      product.externalId === "1" ? { ...product, ...full, variants: soldOut(product) } : product.externalId === "2" ? { ...product, ...empty } : product)));
    const before = await snapshot();
    expect((await sync()).body.data).toMatchObject({ created: 0, hidden: 0 });
    const [first, second] = [await find("1"), await find("2")];
    expect(first).toMatchObject(full);
    expect(first.updatedAt.getTime()).toBeGreaterThan(before.find(({ id }) => id === "1")!.updatedAt.getTime());
    expect(Math.abs(first.updatedAt.getTime() - Date.now())).toBeLessThan(60_000);
    expect(second).toMatchObject(empty);
    expect(first.variants.filter(({ isManuallySoldOut }) => isManuallySoldOut)).toHaveLength(1);
    // 바뀌지 않은 상품은 저장 시각까지 그대로다.
    const others = (rows: typeof before) => rows.filter(({ id }) => id !== "1" && id !== "2");
    expect(others(await snapshot())).toEqual(others(before));
    expect((await sync()).body.data).toMatchObject({ created: 0, updated: 0 });
  });

  it("does not touch the values potata owns", async () => {
    const owned = { rating: 4.5, reviewCount: 12, viewCount: 345, isNew: true, isBest: true, isHot: true };
    const original = await find("1");
    const { createdAt } = await prisma.product.update({ where: { id: "1" }, data: owned });
    read.mockImplementation(edit("1", ({ price }) => ({ price: price + 1 })));
    try {
      expect((await sync()).body.data.updated).toBe(1);
      expect(await find("1")).toMatchObject({ ...owned, createdAt, price: original.price + 1 });
    } finally {
      const { rating, reviewCount, viewCount, isNew, isBest, isHot } = original;
      await prisma.product.update({ where: { id: "1" }, data: { rating, reviewCount, viewCount, isNew, isBest, isHot } });
    }
  });

  it("saves the stock of new options as it is, and keeps a removed option at zero", async () => {
    const gone = await prisma.productVariant.create({ data: { productId: "1", size: "IT-GONE", color: "", stock: 9 } });
    const added = [0, 3].map((stock) => ({ variantId: `it-${stock}`, size: `IT-${stock}`, color: "", stock, isManuallySoldOut: false }));
    read.mockImplementation(edit("1", ({ variants }) => ({ variants: [...variants, ...added] })));
    expect((await sync()).status).toBe(200);
    const { variants } = await find("1");
    const stockOf = (size: string) => variants.find((variant) => variant.size === size)?.stock;
    expect([stockOf("IT-0"), stockOf("IT-3")]).toEqual([0, 3]);
    expect(variants.find(({ id }) => id === gone.id)?.stock).toBe(0);
  });

  it.each([
    ["all-products-gone", change(() => [])],
    ["all-stock-zero", withoutStock],
  ])("stops for a review on %s until it is allowed", async (stop, reader) => {
    const before = await snapshot();
    read.mockImplementation(reader);
    expect(await sync()).toMatchObject({ status: 409, body: { code: "SYNC_NEEDS_REVIEW", data: { stop } } });
    expect(await snapshot()).toEqual(before);
    expect(revalidateTag).not.toHaveBeenCalled();

    expect((await sync("allow-empty")).status).toBe(200);
    const after = await snapshot();
    const isEmpty = stop === "all-products-gone" ? !after.some(({ isActive }) => isActive) : after.every(({ variants }) => variants.every(({ stock }) => stock === 0));
    expect(isEmpty).toBe(true);
  });

  it("only counts in check mode, and the counts match the real sync", async () => {
    await addExtraProduct();
    await prisma.product.update({ where: { id: "2" }, data: { price: 1 } });
    const before = await snapshot();
    const checked = await sync("check");
    expect(checked.body.data).toMatchObject({ created: 0, updated: 1, hidden: 1, stop: null });
    expect(await snapshot()).toEqual(before);
    expect(revalidateTag).not.toHaveBeenCalled();

    const { created, updated, hidden, skipped } = checked.body.data;
    expect((await sync()).body.data).toEqual({ created, updated, hidden, skipped });
  });
});
