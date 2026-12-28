// @vitest-environment node
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { readMedusaCatalog } from "./medusa-catalog";

const KEY = "pk_unit_test_value";
let server: Server | null = null;

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  const created = createServer(handler);
  server = created;
  await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(created.address() as AddressInfo).port}`;
}

async function close() {
  const current = server;
  server = null;
  if (!current) return;
  current.closeAllConnections();
  await new Promise((resolve) => current.close(resolve));
}
afterEach(close);

const read = (baseUrl: string, timeoutMs = 2000) =>
  readMedusaCatalog({ baseUrl, publishableKey: KEY, regionId: "reg_1", timeoutMs });

/** Medusa가 옵션 하나에 붙여 주는 값의 모양. rank는 관리자가 정한 순서다. */
const pick = (title: string, value: string, rank: number | null = 0) => ({ value, rank, option: { title } });
const variant = (id: string, over: Record<string, unknown> = {}) => ({
  id: `variant_${id}`,
  metadata: null,
  manage_inventory: true,
  inventory_quantity: 7,
  options: [pick("Size", "S"), pick("Color", "Black")],
  calculated_price: { calculated_amount: 719, currency_code: "aed" },
  ...over,
});
const product = (id: string, over: Record<string, unknown> = {}) => ({
  id: `prod_${id}`,
  external_id: id,
  title: `Product ${id}`,
  description: null,
  thumbnail: "https://example.com/front.png",
  images: [{ url: "https://example.com/front.png", rank: 0 }],
  metadata: { brand: "Brand", category: "Outer" },
  variants: [variant(id)],
  ...over,
});
const json = (res: ServerResponse, body: unknown, status = 200) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const many = (length: number) => Array.from({ length }, (_, index) => product(String(index + 1)));
const serve = (products: unknown[], count = products.length) => listen((_req, res) => json(res, { products, count }));

describe("readMedusaCatalog", () => {
  it("reads everything in one request and sends the key and region", async () => {
    const all = many(250);
    const requests: { url: string | undefined; key: string | string[] | undefined }[] = [];
    const baseUrl = await listen((req, res) => {
      requests.push({ url: req.url, key: req.headers["x-publishable-api-key"] });
      json(res, { products: all, count: all.length });
    });

    const result = await read(baseUrl);

    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.products.map(({ externalId }) => externalId)).toEqual(all.map(({ external_id }) => external_id));
    expect(result.value.skipped).toEqual([]);
    expect(result.value.products[0]).toEqual({
      externalId: "1",
      name: "Product 1",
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
      imageUrl: "https://example.com/front.png",
      images: ["https://example.com/front.png"],
      sizes: ["S"],
      colors: ["Black"],
      variants: [{ variantId: "variant_1", size: "S", color: "Black", stock: 7, isManuallySoldOut: false }],
    });
    expect(requests).toEqual([{ url: "/store/potata-catalog?region_id=reg_1", key: KEY }]);
  });

  it("returns an empty list when there are no products", async () => {
    expect(await read(await serve([]))).toEqual({ ok: true, value: { products: [], skipped: [] } });
  });

  it.each([
    ["Default is the label for an empty value", [pick("Size", "Default"), pick("Color", "Default")]],
    ["the admin makes a default option when none is entered", [pick("Default option", "Default option value")]],
  ])("reads a product without options: %s", async (_name, options) => {
    const result = await read(await serve([product("1", { variants: [variant("1", { options })] })]));
    expect(result).toMatchObject({
      ok: true,
      value: { products: [{ sizes: [], colors: [], variants: [{ size: "", color: "" }] }], skipped: [] },
    });
  });

  it("reads a product that only has sizes", async () => {
    const result = await read(await serve([product("1", { variants: [variant("1", { options: [pick("Size", "S")] })] })]));
    expect(result).toMatchObject({ ok: true, value: { products: [{ sizes: ["S"], colors: [], variants: [{ size: "S", color: "" }] }] } });
  });

  it("reads the real option value, not the copy left in metadata", async () => {
    const renamed = variant("1", {
      options: [pick("Size", "Small"), pick("Color", "Black")],
      metadata: { potata_size: "S", potata_color: "Black" },
    });
    const result = await read(await serve([product("1", { variants: [renamed] })]));
    expect(result).toMatchObject({ ok: true, value: { products: [{ sizes: ["Small"], variants: [{ size: "Small", color: "Black" }] }] } });
  });

  it("orders sizes and colors by the rank set in the admin", async () => {
    const variants = [["L", 2, "White", 1], ["S", 0, "White", 1], ["M", 1, "Black", 0]].map(([size, sizeRank, color, colorRank], index) =>
      variant(String(index), {
        options: [pick("Size", size as string, sizeRank as number), pick("Color", color as string, colorRank as number)],
      }),
    );
    const result = await read(await serve([product("1", { variants })]));
    expect(result).toMatchObject({ ok: true, value: { products: [{ sizes: ["S", "M", "L"], colors: ["Black", "White"] }] } });
  });

  it("puts values and images without a rank last, as the admin does", async () => {
    const variants = [["XL", null], ["S", 1], ["M", 2]].map(([size, rank], index) =>
      variant(String(index), { options: [pick("Size", size as string, rank as number | null)] }),
    );
    const images = [{ url: "https://example.com/new.png", rank: null }, { url: "https://example.com/front.png", rank: 1 }];
    const result = await read(await serve([product("1", { variants, images })]));
    expect(result).toMatchObject({
      ok: true,
      value: { products: [{ sizes: ["S", "M", "XL"], images: ["https://example.com/front.png", "https://example.com/new.png"] }] },
    });
  });

  it("reads a negative available quantity as none left", async () => {
    const result = await read(await serve([product("1", { variants: [variant("1", { inventory_quantity: -2 })] })]));
    expect(result).toMatchObject({ ok: true, value: { products: [{ variants: [{ stock: 0 }] }] } });
  });

  it("reads every value the copy needs", async () => {
    const sizeGuide = {
      version: 1,
      measurementType: "garment",
      unit: "cm",
      columns: [{ key: "chest", label: "Chest" }],
      rows: [{ size: "S", measurements: { chest: 50 } }],
    };
    const full = product("1", {
      description: " Warm ",
      thumbnail: "https://example.com/b.png",
      images: [{ url: "https://example.com/b.png", rank: 1 }, { url: "https://example.com/a.png", rank: 0 }],
      metadata: {
        brand: " Brand ",
        category: "Shoes",
        original_price: 779,
        discount_rate: 8,
        description_ko: "따뜻함",
        description_en: "Warm coat",
        tags: ["winter", "new"],
        size_guide: sizeGuide,
      },
      variants: [variant("1", { inventory_quantity: 0, metadata: { potata_sold_out: true } })],
    });
    const result = await read(await serve([full]));
    expect(result).toMatchObject({
      ok: true,
      value: {
        products: [
          {
            brand: "Brand",
            category: "Shoes",
            price: 719,
            originalPrice: 779,
            discountRate: 8,
            description: "Warm",
            descriptionKo: "따뜻함",
            descriptionEn: "Warm coat",
            tags: ["winter", "new"],
            sizeGuide,
            imageUrl: "https://example.com/b.png",
            images: ["https://example.com/a.png", "https://example.com/b.png"],
            variants: [{ stock: 0, isManuallySoldOut: true }],
          },
        ],
        skipped: [],
      },
    });
  });

  it("reports a refused connection as unavailable", async () => {
    const baseUrl = await serve([]);
    await close();
    expect(await read(baseUrl)).toEqual({ ok: false, error: { kind: "unavailable" } });
  });

  it("reports a silent server as timeout", async () => {
    const baseUrl = await listen(() => undefined);
    expect(await read(baseUrl, 100)).toEqual({ ok: false, error: { kind: "timeout" } });
  });

  it("reports a body that never finishes as timeout", async () => {
    const baseUrl = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"products":[');
    });
    expect(await read(baseUrl, 100)).toEqual({ ok: false, error: { kind: "timeout" } });
  });

  it.each([400, 401, 500])("reports status %i as http", async (status) => {
    const baseUrl = await listen((_req, res) => json(res, { message: "no" }, status));
    expect(await read(baseUrl)).toEqual({ ok: false, error: { kind: "http", status } });
  });

  it("does not follow a redirect with the key", async () => {
    let followed = false;
    const baseUrl = await listen((req, res) => {
      if (req.url === "/elsewhere") followed = true;
      res.writeHead(302, { location: "/elsewhere" });
      res.end();
    });
    expect(await read(baseUrl)).toEqual({ ok: false, error: { kind: "http", status: 302 } });
    expect(followed).toBe(false);
  });

  it.each([
    ["broken JSON", '{"products":['],
    ["no product list", '{"count":0}'],
    ["no count", '{"products":[]}'],
    ["a count that is not a number", '{"products":[],"count":"0"}'],
    ["an answer cut in the middle", JSON.stringify({ products: many(3), count: 3 }).slice(0, -40)],
    ["a product without a title", JSON.stringify({ products: [{ id: "prod_1" }], count: 1 })],
  ])("reports %s as invalid-response", async (_name, body) => {
    const baseUrl = await listen((_req, res) => {
      res.writeHead(200);
      res.end(body);
    });
    expect(await read(baseUrl)).toEqual({ ok: false, error: { kind: "invalid-response" } });
  });

  it.each([
    ["fewer products than the count", () => serve([product("1")], 2)],
    ["more products than the count", () => serve([product("1"), product("2")], 1)],
    ["the same product twice", () => serve([product("1"), product("1")])],
    ["the same product twice with a count of one", () => serve([product("1"), product("1")], 1)],
  ])("reports %s as invalid-response", async (_name, start) => {
    expect(await read(await start())).toEqual({ ok: false, error: { kind: "invalid-response" } });
  });

  it.each([
    ["missing-external-id", { external_id: null }],
    ["missing-external-id", { external_id: "  " }],
    ["missing-external-id", { external_id: 2 }],
    ["no-variants", { variants: [] }],
    ["invalid-external-id", { external_id: "a/b" }, "a/b"],
    ["invalid-external-id", { external_id: "x".repeat(65) }, "x".repeat(65)],
    ["missing-option", { variants: [variant("2", { options: null })] }],
    ["missing-option", { variants: [variant("2", { options: [] })] }],
    ["missing-option", { variants: [variant("2", { options: [pick("Size", " ")] })] }],
    ["unknown-option", { variants: [variant("2", { options: [pick("Size", "S"), pick("Length", "Long")] })] }],
    ["unknown-option", { variants: [variant("2", { options: [pick("Size", "S"), pick("Size", "M")] })] }],
    ["unknown-option", { variants: [variant("2", { options: [pick("Default option", "Other")] })] }],
    ["duplicate-option", { variants: [variant("2"), variant("3", { calculated_price: { calculated_amount: 900, currency_code: "aed" } })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: null })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: null, currency_code: "aed" } })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: -719, currency_code: "aed" } })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: 719, currency_code: "eur" } })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: 719 } })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: 719.5, currency_code: "aed" } })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: "719", currency_code: "aed" } })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: 0, currency_code: "aed" } })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: 719, currency_code: "usd" } })] }],
    [
      "missing-price",
      { variants: [variant("2"), variant("3", { options: [pick("Size", "M"), pick("Color", "Black")], calculated_price: null })] },
    ],
    [
      "different-prices",
      {
        variants: [
          variant("2"),
          variant("3", { options: [pick("Size", "M")], calculated_price: { calculated_amount: 729, currency_code: "aed" } }),
        ],
      },
    ],
    ["missing-stock", { variants: [variant("2", { inventory_quantity: undefined })] }],
    ["missing-stock", { variants: [variant("2", { inventory_quantity: null })] }],
    ["missing-stock", { variants: [variant("2", { inventory_quantity: 1.5 })] }],
    ["missing-stock", { variants: [variant("2", { inventory_quantity: 2_147_483_648 })] }],
    ["missing-price", { variants: [variant("2", { calculated_price: { calculated_amount: 2_147_483_648, currency_code: "aed" } })] }],
    ["inventory-not-managed", { variants: [variant("2", { manage_inventory: false, inventory_quantity: undefined })] }],
    ["inventory-not-managed", { variants: [variant("2", { manage_inventory: undefined })] }],
    ["invalid-sold-out", { variants: [variant("2", { metadata: { potata_sold_out: "true" } })] }],
    ["invalid-brand", { metadata: null }],
    ["invalid-brand", { metadata: { category: "Outer" } }],
    ["invalid-brand", { metadata: { brand: "  ", category: "Outer" } }],
    ["invalid-category", { metadata: { brand: "Brand" } }],
    ["invalid-category", { metadata: { brand: "Brand", category: "All" } }],
    ["missing-image", { thumbnail: null }],
    ["missing-image", { thumbnail: " " }],
    ["missing-image", { images: [{ url: "" }] }],
    ["invalid-description", { description: 3 }],
    ["invalid-description", { metadata: { brand: "Brand", category: "Outer", description_ko: "x".repeat(10001) } }],
    ["invalid-original-price", { metadata: { brand: "Brand", category: "Outer", original_price: 700 } }],
    ["invalid-original-price", { metadata: { brand: "Brand", category: "Outer", original_price: "779" } }],
    ["invalid-discount-rate", { metadata: { brand: "Brand", category: "Outer", discount_rate: 101 } }],
    ["invalid-discount-rate", { metadata: { brand: "Brand", category: "Outer", discount_rate: -1 } }],
    ["invalid-tags", { metadata: { brand: "Brand", category: "Outer", tags: "winter" } }],
    ["invalid-tags", { metadata: { brand: "Brand", category: "Outer", tags: ["winter", 3] } }],
    ["invalid-size-guide", { metadata: { brand: "Brand", category: "Outer", size_guide: { version: 2 } } }],
  ] as [string, Record<string, unknown>, string?][])("skips a product with the reason %s and keeps the others", async (reason, over, id = "2") => {
    const result = await read(await serve([product("1"), product("2", over)]));
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.products.map(({ externalId }) => externalId)).toEqual(["1"]);
    const externalId = reason === "missing-external-id" ? null : id;
    expect(result.value.skipped).toEqual([{ medusaId: "prod_2", externalId, reason }]);
  });

  it("keeps every option when only the size or the color differs", async () => {
    const options = [["S", "Black"], ["S", "White"], ["M", "Black"]] as const;
    const variants = options.map(([size, color], index) =>
      variant(String(index), { options: [pick("Size", size), pick("Color", color)] }),
    );
    const result = await read(await serve([product("1", { variants })]));
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.skipped).toEqual([]);
    expect(result.value.products[0]?.variants).toMatchObject(options.map(([size, color]) => ({ size, color })));
    expect(result.value.products[0]?.variants).toHaveLength(3);
  });

  it.each([Number.NaN, -1, 1.5])("throws right away when the time limit is %s", async (timeoutMs) => {
    await expect(read("http://127.0.0.1:1", timeoutMs)).rejects.toThrow();
  });

  it("skips every product that shares an external id", async () => {
    const result = await read(await serve([product("1"), product("1", { id: "prod_other" }), product("2")]));
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.products.map(({ externalId }) => externalId)).toEqual(["2"]);
    expect(result.value.skipped).toEqual([
      { medusaId: "prod_1", externalId: "1", reason: "duplicate-external-id" },
      { medusaId: "prod_other", externalId: "1", reason: "duplicate-external-id" },
    ]);
  });

  it("never puts the key or address in an error", async () => {
    const baseUrl = await serve([]);
    await close();
    expect(JSON.stringify(await read(baseUrl))).not.toMatch(/pk_unit|127\.0\.0\.1/);
  });
});
