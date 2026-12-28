// @vitest-environment node
/** 이 PC에서 켠 시험용 Medusa에만 연결한다. 운영이나 다른 서버의 주소를 넣지 않는다. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { readMedusaCatalog } from "./medusa-catalog";

const enabled = process.env.RUN_MEDUSA_INTEGRATION === "1";

function readConfig() {
  const names = ["MEDUSA_TEST_URL", "MEDUSA_TEST_PUBLISHABLE_KEY", "MEDUSA_TEST_REGION_ID"] as const;
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0) throw new Error(`Missing environment values: ${missing.join(", ")}`);
  const [baseUrl, publishableKey, regionId] = names.map((name) => process.env[name] as string);
  if (new URL(baseUrl).hostname !== "127.0.0.1") throw new Error("MEDUSA_TEST_URL must point to 127.0.0.1.");
  return { baseUrl, publishableKey, regionId, timeoutMs: 15_000 };
}
const config = enabled ? readConfig() : null;

/** 옮길 때 넣은 시험 재고(`npm run import:apply -- --stock 7`). */
const STOCK = 7;

type SeedProduct = {
  id: string;
  name: string;
  brand: string;
  price: number;
  originalPrice?: number;
  discountRate?: number;
  imageUrl: string;
  images: string[];
  category: string;
  sizes: string[];
  colors: string[];
  description?: string;
};

/** seed 파일은 불러오기만 해도 DB에 쓰므로, 글자로 읽어 상품 배열 부분만 계산한다. */
function readSeed(): SeedProduct[] {
  const source = readFileSync(fileURLToPath(new URL("../prisma/seed.ts", import.meta.url)), "utf8").replace(/\r\n/g, "\n");
  const match = /^const PRODUCTS = (\[\n[\s\S]*?\n\]);$/m.exec(source);
  if (!match) throw new Error("PRODUCTS was not found in prisma/seed.ts.");
  return JSON.parse(JSON.stringify(runInNewContext(match[1])));
}

const orBlank = (values: string[]) => (values.length > 0 ? values : [""]);
const sorted = (rows: string[]) => [...rows].sort();

describe.skipIf(!enabled)("Medusa catalog compared with the potata seed", () => {
  it("has the same values, options and stock", async () => {
    const seed = readSeed();
    const expected = seed.map((product) => ({
      id: product.id,
      name: product.name,
      brand: product.brand,
      price: product.price,
      originalPrice: product.originalPrice ?? null,
      discountRate: product.discountRate ?? null,
      imageUrl: product.imageUrl,
      images: product.images,
      category: product.category,
      sizes: product.sizes,
      colors: product.colors,
      description: product.description ?? null,
      // 옮기기가 넣지 않는 값이다.
      descriptionKo: null,
      descriptionEn: null,
      tags: [],
      sizeGuide: null,
      variants: sorted(
        orBlank(product.sizes).flatMap((size) =>
          orBlank(product.colors).map((color) => JSON.stringify([size, color, STOCK, false])),
        ),
      ),
    }));

    const result = await readMedusaCatalog(config!);

    expect(result.ok ? "ok" : result.error.kind).toBe("ok");
    if (!result.ok) return;
    const actual = result.value.products.map(({ externalId, variants, ...rest }) => ({
      ...rest,
      id: externalId,
      variants: sorted(
        variants.map(({ size, color, stock, isManuallySoldOut }) => JSON.stringify([size, color, stock, isManuallySoldOut])),
      ),
    }));
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect(result.value.skipped).toEqual([]);
    expect(actual.sort(byId)).toEqual(expected.sort(byId));
    expect(actual).toHaveLength(9);
    expect(actual.flatMap(({ variants }) => variants)).toHaveLength(40);
  });
});
