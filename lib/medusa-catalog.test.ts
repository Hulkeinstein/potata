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

const variant = (id: string, over: Record<string, unknown> = {}) => ({
  id: `variant_${id}`,
  metadata: { potata_size: "S", potata_color: "Black" },
  calculated_price: { calculated_amount: 719, currency_code: "aed" },
  ...over,
});
const product = (id: string, over: Record<string, unknown> = {}) => ({
  id: `prod_${id}`,
  external_id: id,
  title: `Product ${id}`,
  variants: [variant(id)],
  ...over,
});
const json = (res: ServerResponse, body: unknown, status = 200) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
/** offset과 limit을 지키는 서버. afterPage로 읽는 도중의 변화를 흉내 낸다. */
const servePages = (products: unknown[], afterPage: (page: number) => void = () => undefined) => {
  let page = 0;
  return listen((req, res) => {
    const { searchParams } = new URL(req.url ?? "", "http://127.0.0.1");
    const offset = Number(searchParams.get("offset"));
    json(res, { products: products.slice(offset, offset + Number(searchParams.get("limit"))), count: products.length });
    page += 1;
    afterPage(page);
  });
};
const many = (length: number) => Array.from({ length }, (_, index) => product(String(index + 1)));
const serve = (products: unknown[], count = products.length) => listen((_req, res) => json(res, { products, count }));

describe("readMedusaCatalog", () => {
  it("joins every page and sends the key, region and fields", async () => {
    const all = many(250);
    const requests: { url: URL; key: string | string[] | undefined }[] = [];
    const baseUrl = await listen((req, res) => {
      const url = new URL(req.url ?? "", "http://127.0.0.1");
      requests.push({ url, key: req.headers["x-publishable-api-key"] });
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      json(res, { products: all.slice(offset, offset + limit), count: all.length });
    });

    const result = await read(baseUrl);

    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.products.map(({ externalId }) => externalId)).toEqual(all.map(({ external_id }) => external_id));
    expect(result.value.skipped).toEqual([]);
    expect(result.value.products[0]).toEqual({
      externalId: "1",
      name: "Product 1",
      variants: [{ variantId: "variant_1", size: "S", color: "Black", price: 719 }],
    });
    expect(requests.map(({ url }) => url.searchParams.get("offset"))).toEqual(["0", "99", "198"]);
    expect(requests.every(({ key }) => key === KEY)).toBe(true);
    expect(requests[0].url.searchParams.get("region_id")).toBe("reg_1");
    expect(requests.every(({ url }) => url.searchParams.get("order") === "id")).toBe(true);
    expect(requests[0].url.searchParams.get("fields")).toBe(
      "+external_id,+variants.metadata,*variants.calculated_price",
    );
  });

  it("returns an empty list when there are no products", async () => {
    expect(await read(await serve([]))).toEqual({ ok: true, value: { products: [], skipped: [] } });
  });

  it("keeps empty option values", async () => {
    const metadata = { potata_size: "", potata_color: "" };
    const result = await read(await serve([product("1", { variants: [variant("1", { metadata })] })]));
    expect(result).toMatchObject({ ok: true, value: { products: [{ variants: [{ size: "", color: "" }] }] } });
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
  ])("reports %s as invalid-response", async (_name, start) => {
    // 한 쪽만 보내고 뒤 쪽은 같은 내용을 되풀이하는 서버도 여기서 걸린다.
    expect(await read(await start())).toEqual({ ok: false, error: { kind: "invalid-response" } });
  });

  it.each([
    ["an earlier product disappears", (all: unknown[]) => void all.shift()],
    ["a later product disappears", (all: unknown[]) => void all.pop()],
    ["one product appears", (all: unknown[]) => void all.push(product("new"))],
    [
      "one disappears and another appears",
      (all: unknown[]) => {
        all.shift();
        all.push(product("new"));
      },
    ],
  ])("reports invalid-response when %s between pages", async (_name, change) => {
    const all = many(150);
    const baseUrl = await servePages(all, (page) => {
      if (page === 1) change(all);
    });
    expect(await read(baseUrl)).toEqual({ ok: false, error: { kind: "invalid-response" } });
  });

  it("applies one time limit to all pages together", async () => {
    const all = many(250);
    const baseUrl = await listen((req, res) => {
      const offset = Number(new URL(req.url ?? "", "http://127.0.0.1").searchParams.get("offset"));
      setTimeout(() => json(res, { products: all.slice(offset, offset + 100), count: all.length }), 300);
    });
    expect(await read(baseUrl, 600)).toEqual({ ok: false, error: { kind: "timeout" } });
  });

  it("stops at an empty page instead of asking forever", async () => {
    let calls = 0;
    const baseUrl = await listen((_req, res) => {
      calls += 1;
      json(res, { products: calls === 1 ? [product("1")] : [], count: 2 });
    });
    expect(await read(baseUrl)).toEqual({ ok: false, error: { kind: "invalid-response" } });
    expect(calls).toBe(2);
  });

  it("reports a count that changes between pages as invalid-response", async () => {
    let calls = 0;
    const baseUrl = await listen((_req, res) => {
      calls += 1;
      json(res, { products: [product(String(calls))], count: calls + 1 });
    });
    expect(await read(baseUrl)).toEqual({ ok: false, error: { kind: "invalid-response" } });
  });

  it.each([
    ["missing-external-id", { external_id: null }],
    ["missing-external-id", { external_id: "  " }],
    ["missing-external-id", { external_id: 2 }],
    ["no-variants", { variants: [] }],
    ["missing-option", { variants: [variant("2", { metadata: null })] }],
    ["missing-option", { variants: [variant("2", { metadata: { potata_size: 95, potata_color: "Black" } })] }],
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
      { variants: [variant("2"), variant("3", { metadata: { potata_size: "M", potata_color: "Black" }, calculated_price: null })] },
    ],
  ])("skips a product with the reason %s and keeps the others", async (reason, over) => {
    const result = await read(await serve([product("1"), product("2", over)]));
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.products.map(({ externalId }) => externalId)).toEqual(["1"]);
    const externalId = reason === "missing-external-id" ? null : "2";
    expect(result.value.skipped).toEqual([{ medusaId: "prod_2", externalId, reason }]);
  });

  it("keeps every option when only the size or the color differs", async () => {
    const options = [["S", "Black", 719], ["S", "White", 729], ["M", "Black", 739]] as const;
    const variants = options.map(([size, color, amount], index) =>
      variant(String(index), {
        metadata: { potata_size: size, potata_color: color },
        calculated_price: { calculated_amount: amount, currency_code: "aed" },
      }),
    );
    const result = await read(await serve([product("1", { variants })]));
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value.skipped).toEqual([]);
    expect(result.value.products[0]?.variants).toMatchObject(
      options.map(([size, color, price]) => ({ size, color, price })),
    );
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
