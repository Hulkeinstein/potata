import type { MedusaCatalogProduct, SkippedProduct } from "./medusa-catalog";

/** Medusa가 기준인 상품 값. 평점·리뷰 수·조회수처럼 potata가 기준인 값은 여기에 없으므로 덮을 수 없다. */
export type ProductValues = Omit<MedusaCatalogProduct, "externalId" | "variants">;
export interface VariantValues {
  readonly stock: number;
  readonly isManuallySoldOut: boolean;
}

/** potata DB에 있는 지금의 상품. sizeGuide는 DB의 JSON이라 모양을 믿지 않고 그대로 견준다. */
export type CopyProduct = Omit<ProductValues, "category" | "sizeGuide"> & {
  readonly id: string;
  readonly category: string;
  readonly sizeGuide: unknown;
  readonly isActive: boolean;
  readonly variants: readonly (VariantValues & { readonly id: string; readonly size: string; readonly color: string })[];
};

export interface SkippedItem {
  /** 연결 번호가 아예 없을 때만 null이다. */
  readonly externalId: string | null;
  readonly reason: SkippedProduct["reason"] | "image-not-allowed";
}

export interface CatalogSyncPlan {
  readonly create: readonly { readonly id: string; readonly data: ProductValues }[];
  /** 바뀐 칸만 담는다. */
  readonly update: readonly { readonly id: string; readonly data: Partial<ProductValues> & { readonly isActive?: true } }[];
  readonly createVariants: readonly (VariantValues & {
    readonly productId: string;
    readonly size: string;
    readonly color: string;
  })[];
  readonly updateVariants: readonly { readonly id: string; readonly data: Partial<VariantValues> }[];
  readonly hide: readonly string[];
  readonly skipped: readonly SkippedItem[];
  /** 이유가 있으면 쓰지 않는다. 확인용으로 차이는 그대로 담겨 있다. */
  readonly stop: "all-products-gone" | "all-stock-zero" | null;
  /** 화면을 비울 상품. 옵션이나 재고만 바뀐 상품도 들어 있다. */
  readonly refresh: readonly string[];
  readonly visibilityChanged: boolean;
}

interface CatalogSyncInput {
  readonly products: readonly MedusaCatalogProduct[];
  readonly skipped: readonly SkippedProduct[];
  readonly copy: readonly CopyProduct[];
  readonly isImageAllowed: (url: string) => boolean;
}

/** Medusa에서 읽은 상품과 potata의 사본을 견줘 할 일을 정한다. DB·네트워크·시각을 쓰지 않는다. */
export function planCatalogSync({ products, skipped, copy, isImageAllowed }: CatalogSyncInput): CatalogSyncPlan {
  const skippedItems: SkippedItem[] = skipped.map(({ externalId, reason }) => ({ externalId, reason }));
  const accepted: MedusaCatalogProduct[] = [];
  for (const product of products) {
    if ([product.imageUrl, ...product.images].every(isImageAllowed)) accepted.push(product);
    else skippedItems.push({ externalId: product.externalId, reason: "image-not-allowed" });
  }

  const copyById = new Map(copy.map((row) => [row.id, row]));
  const create: CatalogSyncPlan["create"][number][] = [];
  const update: CatalogSyncPlan["update"][number][] = [];
  const createVariants: CatalogSyncPlan["createVariants"][number][] = [];
  const updateVariants: CatalogSyncPlan["updateVariants"][number][] = [];
  const refresh = new Set<string>();
  let shown = false;

  for (const { externalId: id, variants, ...values } of accepted.sort((a, b) => byText(a.externalId, b.externalId))) {
    const row = copyById.get(id);
    if (!row) {
      create.push({ id, data: values });
      refresh.add(id);
    } else {
      const data = { ...changedValues(values, row), ...(row.isActive ? {} : { isActive: true as const }) };
      if (Object.keys(data).length > 0) {
        update.push({ id, data });
        refresh.add(id);
      }
    }
    if (!row?.isActive) shown = true;

    const remaining = new Map(row?.variants.map((variant) => [optionKey(variant), variant]));
    for (const variant of variants) {
      const { size, color, stock, isManuallySoldOut } = variant;
      const existing = remaining.get(optionKey(variant));
      remaining.delete(optionKey(variant));
      // DB의 재고 기본값은 5다. 빠뜨리면 없는 재고가 생기므로 두 값을 항상 적는다.
      if (!existing) createVariants.push({ productId: id, size, color, stock, isManuallySoldOut });
      else {
        const data = {
          ...(existing.stock === stock ? {} : { stock }),
          ...(existing.isManuallySoldOut === isManuallySoldOut ? {} : { isManuallySoldOut }),
        };
        if (Object.keys(data).length === 0) continue;
        updateVariants.push({ id: existing.id, data });
      }
      refresh.add(id);
    }
    // 장바구니와 주문이 옵션 행을 가리키므로 지우지 않고 살 수 없게만 한다.
    for (const variant of remaining.values()) {
      if (variant.stock === 0) continue;
      updateVariants.push({ id: variant.id, data: { stock: 0 } });
      refresh.add(id);
    }
  }

  const known = new Set([...accepted, ...skippedItems].map(({ externalId }) => externalId));
  const hide = copy.filter(({ id, isActive }) => isActive && !known.has(id)).map(({ id }) => id).sort(byText);
  for (const id of hide) refresh.add(id);

  return {
    create,
    update,
    createVariants,
    updateVariants,
    hide,
    skipped: skippedItems,
    stop: stopReason(accepted, known, copy),
    refresh: [...refresh].sort(byText),
    visibilityChanged: shown || hide.length > 0,
  };
}

function stopReason(
  products: readonly MedusaCatalogProduct[],
  known: ReadonlySet<string | null>,
  copy: readonly CopyProduct[],
): CatalogSyncPlan["stop"] {
  const active = copy.filter(({ isActive }) => isActive);
  // 읽기 key의 판매 채널이 바뀌면 오류 없이 상품이 0개이거나 다른 상품만 보일 수 있다.
  if (active.length > 0 && !active.some(({ id }) => known.has(id))) return "all-products-gone";

  // 판매 채널과 창고의 연결이 빠지면 모든 재고가 0으로 보인다.
  const ids = new Set(products.map(({ externalId }) => externalId));
  const hasStock = ({ variants }: { readonly variants: readonly { readonly stock: number }[] }) =>
    variants.some(({ stock }) => stock > 0);
  if (products.length > 0 && !products.some(hasStock) && active.some((row) => ids.has(row.id) && hasStock(row))) {
    return "all-stock-zero";
  }
  return null;
}

function changedValues(values: ProductValues, row: CopyProduct): Partial<ProductValues> {
  const changed = (Object.keys(values) as (keyof ProductValues)[]).filter((key) => canonical(values[key]) !== canonical(row[key]));
  return Object.fromEntries(changed.map((key) => [key, values[key]]));
}

/** Medusa와 DB는 JSON을 저장하면서 이름의 순서를 바꿀 수 있다. 배열의 순서는 뜻이 있으므로 그대로 견준다. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "object" && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => byText(a, b)))
      : item,
  );
}

const optionKey = ({ size, color }: { readonly size: string; readonly color: string }) => JSON.stringify([size, color]);
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
