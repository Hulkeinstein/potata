import { describe, expect, it } from "vitest";
import type { MedusaCatalogProduct, MedusaCatalogVariant, SkippedProduct } from "./medusa-catalog";
import { planCatalogSync, type CatalogSyncPlan, type CopyProduct } from "./catalog-sync-plan";

const GUIDE = {
  version: 1,
  measurementType: "garment",
  unit: "cm",
  columns: [{ key: "chest", label: "Chest" }, { key: "length", label: "Length" }],
  rows: [{ size: "S", measurements: { chest: 50, length: 68 } }, { size: "M", measurements: { chest: 53, length: 70 } }],
} as const;

const variant = (over: Partial<MedusaCatalogVariant> = {}): MedusaCatalogVariant => ({
  variantId: "variant_1",
  size: "S",
  color: "Black",
  stock: 7,
  isManuallySoldOut: false,
  ...over,
});
const product = (over: Partial<MedusaCatalogProduct> = {}): MedusaCatalogProduct => ({
  externalId: "1",
  name: "Coat",
  price: 719,
  brand: "Brand",
  category: "Outer",
  description: "Warm",
  descriptionKo: null,
  descriptionEn: null,
  originalPrice: null,
  discountRate: null,
  tags: [],
  sizeGuide: null,
  imageUrl: "https://ok.example/a.png",
  images: ["https://ok.example/a.png"],
  sizes: ["S"],
  colors: ["Black"],
  variants: [variant()],
  ...over,
});
const skip = (externalId: string | null, reason: SkippedProduct["reason"] = "missing-price"): SkippedProduct => ({
  medusaId: `prod_${externalId}`,
  externalId,
  reason,
});
const isImageAllowed = (url: string) => url.startsWith("https://ok.example/");

/** 계획을 사본에 그대로 적용한다. 다시 계획했을 때 차이가 없어야 한다. */
function apply(copy: readonly CopyProduct[], plan: CatalogSyncPlan): CopyProduct[] {
  const next = new Map(copy.map((row) => [row.id, structuredClone(row) as CopyProduct]));
  const mutable = (id: string) => next.get(id) as unknown as { variants: unknown[] } & Record<string, unknown>;
  for (const { id, data } of plan.create) next.set(id, { id, ...data, isActive: true, variants: [] } as CopyProduct);
  for (const { id, data } of plan.update) Object.assign(mutable(id), data);
  for (const { productId, ...data } of plan.createVariants) {
    mutable(productId).variants.push({ id: `${productId}:${data.size}:${data.color}`, ...data });
  }
  for (const { id, data } of plan.updateVariants) {
    for (const row of next.values()) for (const item of row.variants) if (item.id === id) Object.assign(item, data);
  }
  for (const id of plan.hide) Object.assign(mutable(id), { isActive: false });
  return [...next.values()];
}
const plan = (products: MedusaCatalogProduct[], copy: CopyProduct[], skipped: SkippedProduct[] = []) =>
  planCatalogSync({ products, skipped, copy, isImageAllowed });
/** 이 상품들을 이미 옮겨 둔 사본. */
const copied = (...products: MedusaCatalogProduct[]) => apply([], plan(products, []));
const EMPTY = { create: [], update: [], createVariants: [], updateVariants: [], hide: [], refresh: [], visibilityChanged: false };

describe("planCatalogSync", () => {
  it("creates a product with every option, stock and sold-out flag", () => {
    const result = plan([product({ sizes: ["S", "M"], variants: [variant({ stock: 0, isManuallySoldOut: true }), variant({ size: "M", stock: 3 })] })], []);
    expect(result.create).toHaveLength(1);
    expect(result.create[0]).toMatchObject({ id: "1", data: { name: "Coat", price: 719, sizes: ["S", "M"] } });
    expect(result.createVariants).toEqual([
      { productId: "1", size: "S", color: "Black", stock: 0, isManuallySoldOut: true },
      { productId: "1", size: "M", color: "Black", stock: 3, isManuallySoldOut: false },
    ]);
    expect(result).toMatchObject({ refresh: ["1"], visibilityChanged: true, stop: null });
  });

  it("never writes values that belong to potata", () => {
    const [created] = plan([product()], []).create;
    expect(Object.keys(created.data).sort()).toEqual([
      "brand", "category", "colors", "description", "descriptionEn", "descriptionKo", "discountRate", "images",
      "imageUrl", "name", "originalPrice", "price", "sizeGuide", "sizes", "tags",
    ].sort());
  });

  it("finds no difference after the plan is applied", () => {
    const before = copied(product({ sizeGuide: GUIDE }), product({ externalId: "2" }), product({ externalId: "3" }));
    const products = [
      product({ price: 800, sizes: ["M"], variants: [variant({ size: "M", stock: 2 })], sizeGuide: null }),
      product({ externalId: "4", sizeGuide: GUIDE }),
    ];
    const first = plan(products, before, [skip("2")]);
    expect(first).not.toMatchObject(EMPTY);
    expect(plan(products, apply(before, first), [skip("2")])).toMatchObject({ ...EMPTY, stop: null });
  });

  it("writes only the changed field", () => {
    const result = plan([product({ price: 800 })], copied(product()));
    expect(result.update).toEqual([{ id: "1", data: { price: 800 } }]);
    expect(result).toMatchObject({ createVariants: [], updateVariants: [], refresh: ["1"], visibilityChanged: false });
  });

  it.each([
    ["images", { images: ["https://ok.example/b.png", "https://ok.example/a.png"] }, { images: ["https://ok.example/a.png", "https://ok.example/b.png"] }],
    ["sizes", { sizes: ["S", "M"] }, { sizes: ["M", "S"] }],
    ["colors", { colors: ["Black", "White"] }, { colors: ["White", "Black"] }],
    ["tags", { tags: ["a", "b"] }, { tags: ["b", "a"] }],
  ])("treats a new order of %s as a change", (field, before, after) => {
    const result = plan([product(after)], copied(product(before)));
    expect(result.update.map(({ data }) => Object.keys(data))).toEqual([[field]]);
  });

  it("refreshes a product when only its stock or sold-out flag changed", () => {
    const [before] = copied(product());
    const result = plan([product({ variants: [variant({ stock: 6, isManuallySoldOut: true })] })], [before]);
    expect(result.updateVariants).toEqual([{ id: before.variants[0].id, data: { stock: 6, isManuallySoldOut: true } }]);
    expect(result).toMatchObject({ update: [], refresh: ["1"], visibilityChanged: false });
  });

  it("hides a product that is gone, and shows it again when it comes back", () => {
    const before = copied(product(), product({ externalId: "2" }));
    const gone = plan([product()], before);
    expect(gone).toMatchObject({ ...EMPTY, hide: ["2"], refresh: ["2"], visibilityChanged: true });
    const back = plan([product(), product({ externalId: "2" })], apply(before, gone));
    expect(back).toMatchObject({ update: [{ id: "2", data: { isActive: true } }], refresh: ["2"], visibilityChanged: true });
  });

  it("keeps the copy of a skipped product as it is", () => {
    const before = copied(product(), product({ externalId: "2" }));
    const result = plan([product()], before, [skip("2")]);
    expect(result).toMatchObject({ ...EMPTY, stop: null });
    expect(result.skipped).toEqual([{ externalId: "2", reason: "missing-price" }]);
  });

  it("does not create a skipped product", () => {
    expect(plan([product()], copied(product()), [skip("9")])).toMatchObject(EMPTY);
  });

  it("hides the copy when the external id was erased, because it cannot be matched", () => {
    const result = plan([product()], copied(product(), product({ externalId: "2" })), [skip(null, "missing-external-id")]);
    expect(result.hide).toEqual(["2"]);
    expect(result.skipped).toEqual([{ externalId: null, reason: "missing-external-id" }]);
  });

  it.each([
    ["the main image", { imageUrl: "https://no.example/a.png" }],
    ["one of the images", { images: ["https://ok.example/a.png", "https://no.example/b.png"] }],
  ])("skips a product when %s is not allowed", (_name, over) => {
    const result = plan([product({ price: 800, ...over }), product({ externalId: "2" })], copied(product(), product({ externalId: "2" })));
    expect(result).toMatchObject(EMPTY);
    expect(result.skipped).toEqual([{ externalId: "1", reason: "image-not-allowed" }]);
  });

  it("sets a removed option to zero, once, and reuses its row when it comes back", () => {
    const both = product({ sizes: ["S", "M"], variants: [variant(), variant({ size: "M", stock: 4 })] });
    const before = copied(both);
    const id = before[0].variants[1].id;
    const removed = plan([product()], before);
    expect(removed).toMatchObject({ update: [{ id: "1", data: { sizes: ["S"] } }], updateVariants: [{ id, data: { stock: 0 } }] });
    const after = apply(before, removed);
    expect(plan([product()], after)).toMatchObject(EMPTY);
    expect(plan([both], after)).toMatchObject({ createVariants: [], updateVariants: [{ id, data: { stock: 4 } }] });
  });

  it("treats a renamed option as a new one", () => {
    const result = plan([product({ sizes: ["Small"], variants: [variant({ size: "Small" })] })], copied(product()));
    expect(result.createVariants).toEqual([{ productId: "1", size: "Small", color: "Black", stock: 7, isManuallySoldOut: false }]);
    expect(result.updateVariants).toMatchObject([{ data: { stock: 0 } }]);
  });

  describe("size guide", () => {
    const reversed = {
      rows: GUIDE.rows.map(({ size, measurements }) => ({ measurements: { length: measurements.length, chest: measurements.chest }, size })),
      columns: GUIDE.columns.map(({ key, label }) => ({ label, key })),
      unit: "cm",
      measurementType: "garment",
      version: 1,
    } as const;

    it("ignores the order of the names inside", () => {
      const [before] = copied(product({ sizeGuide: GUIDE }));
      expect(plan([product({ sizeGuide: reversed })], [before])).toMatchObject(EMPTY);
    });

    it("sees a different order of rows, a changed number and a removal", () => {
      const before = copied(product({ sizeGuide: GUIDE }));
      const changed = { ...GUIDE, rows: [{ size: "S", measurements: { chest: 51, length: 68 } }, GUIDE.rows[1]] };
      for (const sizeGuide of [{ ...GUIDE, rows: [...GUIDE.rows].reverse() }, changed, null]) {
        expect(plan([product({ sizeGuide })], before).update).toEqual([{ id: "1", data: { sizeGuide } }]);
      }
    });
  });

  describe("stop reasons", () => {
    it("stops when every product is gone, and still reports the counts", () => {
      expect(plan([], copied(product(), product({ externalId: "2" })))).toMatchObject({ stop: "all-products-gone", hide: ["1", "2"] });
    });

    it("stops when no external id is known any more", () => {
      expect(plan([], copied(product()), [skip(null, "missing-external-id")]).stop).toBe("all-products-gone");
    });

    it("stops when only products it never showed are left", () => {
      const before = copied(product(), product({ externalId: "2" }));
      expect(plan([product({ externalId: "other" })], before)).toMatchObject({ stop: "all-products-gone", hide: ["1", "2"] });
      expect(plan([], before, [skip("a/b", "invalid-external-id")]).stop).toBe("all-products-gone");
    });

    it("does not stop when one shown product is still there", () => {
      expect(plan([product()], copied(product(), product({ externalId: "2" }))).stop).toBeNull();
    });

    it("does not stop when every known product was skipped", () => {
      expect(plan([], copied(product()), [skip("1")])).toMatchObject({ ...EMPTY, stop: null });
    });

    it("does not stop when nothing was shown before", () => {
      const hidden = copied(product()).map((row) => ({ ...row, isActive: false }));
      expect(plan([], hidden)).toMatchObject({ ...EMPTY, stop: null });
      expect(plan([], []).stop).toBeNull();
    });

    const none = product({ variants: [variant({ stock: 0 })] });
    it("stops when all stock turned zero", () => {
      expect(plan([none], copied(product()))).toMatchObject({ stop: "all-stock-zero", updateVariants: [{ data: { stock: 0 } }] });
    });

    it("does not stop when one product still has stock", () => {
      expect(plan([none, product({ externalId: "2" })], copied(product(), product({ externalId: "2" }))).stop).toBeNull();
    });

    it("does not stop when the copy had no stock either", () => {
      expect(plan([{ ...none, price: 800 }], copied(none))).toMatchObject({ stop: null, update: [{ data: { price: 800 } }] });
    });

    it("does not stop when only a hidden copy had stock", () => {
      const before = copied(product()).map((row) => ({ ...row, isActive: false }));
      expect(plan([none], before).stop).toBeNull();
    });
  });

  it("orders the work by product id whatever the input order is", () => {
    const result = plan([product({ externalId: "b" }), product({ externalId: "a" }), product({ externalId: "10" })], []);
    expect(result.create.map(({ id }) => id)).toEqual(["10", "a", "b"]);
    expect(result.createVariants.map(({ productId }) => productId)).toEqual(["10", "a", "b"]);
    expect(result.refresh).toEqual(["10", "a", "b"]);
  });

  it("does not change its input", () => {
    const products = [product({ externalId: "2" }), product()];
    const before = copied(product());
    const snapshot = structuredClone({ products, before });
    plan(products, before);
    expect({ products, before }).toEqual(snapshot);
  });
});
