import "server-only"; // 읽기 key를 다루는 모듈 — 클라이언트 번들로 끌려가면 빌드가 실패해야 한다

const PAGE_SIZE = 100;
// 이름만 나열하면 옵션 metadata가 응답에서 조용히 빠진다. 기본 항목에 더하는 `+`·`*` 형태로만 요청한다.
// external_id는 기본 항목에 없어 따로 요청한다.
const FIELDS = "+external_id,+variants.metadata,*variants.calculated_price";
const CURRENCY = "aed";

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
  /** AED. potata의 Product.price와 같은 단위다. */
  readonly price: number;
}

export interface MedusaCatalogProduct {
  /** potata의 Product.id. */
  readonly externalId: string;
  readonly name: string;
  readonly variants: readonly MedusaCatalogVariant[];
}

export interface SkippedProduct {
  readonly medusaId: string;
  /** 잠시 빠진 상품과 사라진 상품을 구분할 수 있게 남긴다. 연결 번호 자체가 없을 때만 null이다. */
  readonly externalId: string | null;
  readonly reason:
    | "missing-external-id"
    | "duplicate-external-id"
    | "no-variants"
    | "missing-option"
    | "duplicate-option"
    | "missing-price";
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

function toProduct(product: Json, duplicated: boolean): MedusaCatalogProduct | SkippedProduct["reason"] {
  if (!isText(product.external_id)) return "missing-external-id";
  // 어느 쪽이 맞는지 알 수 없으므로 하나를 고르지 않고 모두 뺀다.
  if (duplicated) return "duplicate-external-id";
  if (!Array.isArray(product.variants) || product.variants.length === 0) return "no-variants";

  const variants: MedusaCatalogVariant[] = [];
  const options = new Set<string>();
  for (const variant of product.variants) {
    // 표시 이름이 아니라 원래 옵션 값을 읽는다. 빈 글자도 올바른 값이다.
    const option = isObject(variant) && isObject(variant.metadata) ? variant.metadata : null;
    if (!isObject(variant) || !isText(variant.id) || !option) return "missing-option";
    const { potata_size: size, potata_color: color } = option;
    if (typeof size !== "string" || typeof color !== "string") return "missing-option";
    // potata는 사이즈와 색상으로 옵션을 구분한다. 겹치면 어느 가격이 맞는지 알 수 없다.
    const optionKey = JSON.stringify([size, color]);
    if (options.has(optionKey)) return "duplicate-option";
    options.add(optionKey);
    const price = readPrice(variant.calculated_price);
    if (price === null) return "missing-price";
    variants.push({ variantId: variant.id, size, color, price });
  }
  return { externalId: product.external_id, name: product.title as string, variants };
}

/** 가격이 없거나 AED 정수가 아니면 0원으로 채우지 않고 null을 돌려준다. */
function readPrice(value: unknown): number | null {
  if (!isObject(value) || value.currency_code !== CURRENCY) return null;
  const amount = value.calculated_amount;
  return typeof amount === "number" && Number.isInteger(amount) && amount > 0 ? amount : null;
}
