import "server-only"; // 읽기 key를 다루는 모듈 — 클라이언트 번들로 끌려가면 빌드가 실패해야 한다
import { CATEGORIES } from "@/lib/constants";
import { parseDescriptionField } from "@/lib/product-description";
import { parseSizeGuide, type SizeGuide } from "@/lib/size-guide";
import type { ProductCategory } from "@/types";

const PAGE_SIZE = 100;
// 이름만 나열하면 나머지 항목이 응답에서 조용히 빠진다. 기본 항목에 더하는 `+`·`*` 형태로만 요청한다.
const FIELDS = [
  "+external_id",
  "+metadata",
  "*images",
  "+variants.metadata",
  "+variants.manage_inventory",
  "+variants.inventory_quantity",
  "*variants.options",
  "*variants.calculated_price",
].join(",");
const CURRENCY = "aed";
// 이 번호가 상품 주소에 그대로 들어간다.
const EXTERNAL_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
// DB의 정수 칸을 넘는 값 하나가 전체 저장을 실패시키지 않게 여기서 거른다.
const MAX_INTEGER = 2_147_483_647;
/** 옮기기가 빈 옵션 값 대신 넣은 이름. Medusa는 빈 값을 받지 않는다. */
const EMPTY_OPTION_LABEL = "Default";
/** 관리자 화면이 옵션을 입력하지 않은 상품에 스스로 만드는 옵션. */
const NO_OPTION = { title: "Default option", value: "Default option value" } as const;

export interface MedusaCatalogConfig {
  readonly baseUrl: string;
  readonly publishableKey: string;
  readonly regionId: string;
  /** 모든 쪽을 다 받는 데 허용하는 전체 시간. 0 이상의 정수가 아니면 설정 실수이므로 예외가 난다. */
  readonly timeoutMs: number;
}

export interface MedusaCatalogVariant {
  readonly variantId: string;
  readonly size: string;
  readonly color: string;
  /** 지금 살 수 있는 수량. */
  readonly stock: number;
  readonly isManuallySoldOut: boolean;
}

export interface MedusaCatalogProduct {
  /** potata의 Product.id. */
  readonly externalId: string;
  readonly name: string;
  /** AED. 한 상품에 가격은 하나다. */
  readonly price: number;
  readonly brand: string;
  readonly category: ProductCategory;
  readonly description: string | null;
  readonly descriptionKo: string | null;
  readonly descriptionEn: string | null;
  readonly originalPrice: number | null;
  readonly discountRate: number | null;
  readonly tags: readonly string[];
  readonly sizeGuide: SizeGuide | null;
  /** 대표 사진. 주소가 허용된 곳인지는 여기서 보지 않는다. */
  readonly imageUrl: string;
  readonly images: readonly string[];
  /** 관리자가 정한 순서. 옵션이 없는 상품은 빈 목록이다. */
  readonly sizes: readonly string[];
  readonly colors: readonly string[];
  readonly variants: readonly MedusaCatalogVariant[];
}

export interface SkippedProduct {
  readonly medusaId: string;
  /** 잠시 빠진 상품과 사라진 상품을 구분할 수 있게 남긴다. 연결 번호 자체가 없을 때만 null이다. */
  readonly externalId: string | null;
  readonly reason:
    | "missing-external-id"
    | "invalid-external-id"
    | "duplicate-external-id"
    | "no-variants"
    | "missing-option"
    | "unknown-option"
    | "duplicate-option"
    | "missing-price"
    | "different-prices"
    | "missing-stock"
    | "inventory-not-managed"
    | "invalid-sold-out"
    | "invalid-brand"
    | "invalid-category"
    | "missing-image"
    | "invalid-description"
    | "invalid-original-price"
    | "invalid-discount-rate"
    | "invalid-tags"
    | "invalid-size-guide";
}

export type MedusaCatalogError =
  | { readonly kind: "unavailable" | "timeout" | "invalid-response" }
  | { readonly kind: "http"; readonly status: number };

export type MedusaCatalogResult =
  | {
      readonly ok: true;
      readonly value: { readonly products: readonly MedusaCatalogProduct[]; readonly skipped: readonly SkippedProduct[] };
    }
  | { readonly ok: false; readonly error: MedusaCatalogError };

type Json = Record<string, unknown>;
type Page = { readonly count: number; readonly products: readonly Json[] };
type PageResult = { readonly ok: true; readonly value: Page } | { readonly ok: false; readonly error: MedusaCatalogError };

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value <= MAX_INTEGER;

/**
 * Medusa의 판매 중 상품을 모두 읽는다. 일부만 읽힌 목록을 전체처럼 돌려주지 않는다.
 * 이미 받은 구간 안에서만 상품이 바뀌면 알아채지 못한다. 다음 읽기와 정기 대조가 바로잡는다.
 */
export async function readMedusaCatalog(config: MedusaCatalogConfig): Promise<MedusaCatalogResult> {
  const signal = AbortSignal.timeout(config.timeoutMs);
  const invalid: MedusaCatalogResult = { ok: false, error: { kind: "invalid-response" } };
  const raw: Json[] = [];
  let total: number | null = null;

  do {
    // 앞쪽의 마지막 상품을 한 번 더 받아 견준다. 읽는 사이에 하나가 빠지고 하나가 늘면
    // 전체 개수는 같아도 순서가 밀려 상품 하나를 건너뛰기 때문이다.
    const last = raw.at(-1);
    const page = await fetchPage(config, last ? raw.length - 1 : 0, signal);
    if (!page.ok) return page;
    if (total !== null && page.value.count !== total) return invalid;
    total = page.value.count;
    if (last && page.value.products[0]?.id !== last.id) return invalid;
    const added = last ? page.value.products.slice(1) : page.value.products;
    if (added.length === 0 && raw.length < total) return invalid;
    for (const product of added) raw.push(product);
  } while (raw.length < total);

  if (raw.length !== total || new Set(raw.map((product) => product.id)).size !== total) return invalid;
  return toCatalog(raw);
}

async function fetchPage(config: MedusaCatalogConfig, offset: number, signal: AbortSignal): Promise<PageResult> {
  let text: string;
  try {
    const url = new URL("/store/products", config.baseUrl);
    url.search = new URLSearchParams({
      region_id: config.regionId,
      fields: FIELDS,
      order: "id",
      limit: String(PAGE_SIZE),
      offset: String(offset),
    }).toString();
    const response = await fetch(url, {
      headers: { "x-publishable-api-key": config.publishableKey },
      cache: "no-store",
      // 다른 주소로 넘어가면서 key가 함께 전달되지 않게 한다.
      redirect: "manual",
      signal,
    });
    if (!response.ok) return { ok: false, error: { kind: "http", status: response.status } };
    text = await response.text();
  } catch {
    // 원래 오류에는 주소가 들어 있을 수 있어 종류만 돌려준다.
    return { ok: false, error: { kind: signal.aborted ? "timeout" : "unavailable" } };
  }

  const page = parsePage(text);
  return page ? { ok: true, value: page } : { ok: false, error: { kind: "invalid-response" } };
}

function parsePage(text: string): Page | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(body) || !Array.isArray(body.products)) return null;
  const { count, products } = body;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return null;
  const wellFormed = products.every((product) => isObject(product) && isText(product.id) && isText(product.title));
  return wellFormed ? { count, products } : null;
}

function toCatalog(raw: readonly Json[]): MedusaCatalogResult {
  const seen = new Map<unknown, number>();
  for (const product of raw) seen.set(product.external_id, (seen.get(product.external_id) ?? 0) + 1);

  const products: MedusaCatalogProduct[] = [];
  const skipped: SkippedProduct[] = [];
  for (const product of raw) {
    const converted = toProduct(product, (seen.get(product.external_id) ?? 0) > 1);
    if (typeof converted === "string") {
      const externalId = isText(product.external_id) ? product.external_id : null;
      skipped.push({ medusaId: product.id as string, externalId, reason: converted });
    } else products.push(converted);
  }
  return { ok: true, value: { products, skipped } };
}

type Reason = SkippedProduct["reason"];
type Option = { readonly value: string; readonly rank: number };

function toProduct(product: Json, duplicated: boolean): MedusaCatalogProduct | Reason {
  const externalId = product.external_id;
  if (!isText(externalId)) return "missing-external-id";
  if (!EXTERNAL_ID.test(externalId)) return "invalid-external-id";
  // 어느 쪽이 맞는지 알 수 없으므로 하나를 고르지 않고 모두 뺀다.
  if (duplicated) return "duplicate-external-id";
  const options = toVariants(product.variants);
  if (typeof options === "string") return options;
  const details = toDetails(product, options.price);
  if (typeof details === "string") return details;
  return { externalId, name: product.title as string, ...details, ...options };
}

function toVariants(raw: unknown): Pick<MedusaCatalogProduct, "price" | "sizes" | "colors" | "variants"> | Reason {
  if (!Array.isArray(raw) || raw.length === 0) return "no-variants";

  const variants: MedusaCatalogVariant[] = [];
  const seen = new Set<string>();
  const sizes: Option[] = [];
  const colors: Option[] = [];
  let productPrice: number | null = null;
  for (const variant of raw) {
    if (!isObject(variant) || !isText(variant.id)) return "missing-option";
    const option = readOptions(variant.options);
    if (typeof option === "string") return option;
    const size = option.size.value;
    const color = option.color.value;
    // potata는 사이즈와 색상으로 옵션을 구분한다. 겹치면 어느 쪽이 맞는지 알 수 없다.
    const key = JSON.stringify([size, color]);
    if (seen.has(key)) return "duplicate-option";
    seen.add(key);

    const price = readPrice(variant.calculated_price);
    if (price === null) return "missing-price";
    if (productPrice !== null && price !== productPrice) return "different-prices";
    productPrice = price;

    // 꺼져 있으면 수량과 상관없이 계속 팔리므로 재고 숫자를 지어내지 않는다.
    if (variant.manage_inventory !== true) return "inventory-not-managed";
    const quantity = variant.inventory_quantity;
    if (!isInteger(quantity)) return "missing-stock";
    const soldOut = isObject(variant.metadata) ? (variant.metadata.potata_sold_out ?? false) : false;
    if (typeof soldOut !== "boolean") return "invalid-sold-out";

    sizes.push(option.size);
    colors.push(option.color);
    // 예약이 재고보다 많으면 음수가 올 수 있다. 살 수 있는 수는 0이다.
    variants.push({ variantId: variant.id, size, color, stock: Math.max(0, quantity), isManuallySoldOut: soldOut });
  }
  if (productPrice === null) return "missing-price";
  return { price: productPrice, sizes: inOrder(sizes), colors: inOrder(colors), variants };
}

/** 부가 정보에 남은 옛 값이 아니라 실제 옵션 값을 읽는다. 관리자에서 이름을 바꿔도 부가 정보는 그대로이기 때문이다. */
function readOptions(raw: unknown): { readonly size: Option; readonly color: Option } | Reason {
  if (!Array.isArray(raw) || raw.length === 0) return "missing-option";
  const found = new Map<string, Option>();
  for (const item of raw) {
    if (!isObject(item) || !isObject(item.option) || !isText(item.value)) return "missing-option";
    const { title } = item.option;
    if (title === NO_OPTION.title && item.value === NO_OPTION.value) continue;
    if ((title !== "Size" && title !== "Color") || found.has(title)) return "unknown-option";
    found.set(title, {
      value: item.value === EMPTY_OPTION_LABEL ? "" : item.value,
      rank: readRank(item.rank),
    });
  }
  const none: Option = { value: "", rank: 0 };
  return { size: found.get("Size") ?? none, color: found.get("Color") ?? none };
}

/** 함께 쓰는 옵션에 값만 더하면 순서가 비어 있다. 관리자 화면처럼 맨 뒤로 본다. */
const readRank = (rank: unknown): number => (typeof rank === "number" ? rank : Number.MAX_SAFE_INTEGER);

const inOrder = (options: readonly Option[]): string[] => [
  ...new Set([...options].sort((a, b) => a.rank - b.rank).flatMap(({ value }) => (value === "" ? [] : [value]))),
];

type Details = Omit<MedusaCatalogProduct, "externalId" | "name" | "price" | "sizes" | "colors" | "variants">;

/** 꼭 있어야 하는 값이 없거나, 없어도 되는 값의 형식이 틀리면 고쳐 읽지 않고 이유를 돌려준다. */
function toDetails(product: Json, price: number): Details | Reason {
  const metadata = isObject(product.metadata) ? product.metadata : {};

  if (!isText(metadata.brand)) return "invalid-brand";
  const category = CATEGORIES.find((item) => item !== "All" && item === metadata.category);
  if (!category) return "invalid-category";
  const images = readImages(product.images);
  if (!isText(product.thumbnail) || !images) return "missing-image";

  const description = parseDescriptionField(product.description);
  const descriptionKo = parseDescriptionField(metadata.description_ko);
  const descriptionEn = parseDescriptionField(metadata.description_en);
  if (!description.valid || !descriptionKo.valid || !descriptionEn.valid) return "invalid-description";

  const originalPrice = metadata.original_price ?? null;
  if (originalPrice !== null && (!isInteger(originalPrice) || originalPrice < price)) return "invalid-original-price";
  const discountRate = metadata.discount_rate ?? null;
  if (discountRate !== null && (!isInteger(discountRate) || discountRate < 0 || discountRate > 100)) {
    return "invalid-discount-rate";
  }
  const tags = metadata.tags ?? [];
  if (!Array.isArray(tags) || !tags.every(isText)) return "invalid-tags";
  // 상품의 사이즈와 맞는지는 화면이 확인한다(lib/products.ts).
  const sizeGuide = parseSizeGuide(metadata.size_guide);
  if (!sizeGuide && (metadata.size_guide ?? null) !== null) return "invalid-size-guide";

  return {
    brand: metadata.brand.trim(),
    category,
    description: description.value,
    descriptionKo: descriptionKo.value,
    descriptionEn: descriptionEn.value,
    originalPrice,
    discountRate,
    tags,
    sizeGuide,
    imageUrl: product.thumbnail,
    images,
  };
}

function readImages(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const images: { url: string; rank: number }[] = [];
  for (const image of raw) {
    if (!isObject(image) || !isText(image.url)) return null;
    images.push({ url: image.url, rank: readRank(image.rank) });
  }
  return images.sort((a, b) => a.rank - b.rank).map(({ url }) => url);
}

/** 가격이 없거나 AED 정수가 아니면 0원으로 채우지 않고 null을 돌려준다. */
function readPrice(value: unknown): number | null {
  if (!isObject(value) || value.currency_code !== CURRENCY) return null;
  const amount = value.calculated_amount;
  return isInteger(amount) && amount > 0 ? amount : null;
}
