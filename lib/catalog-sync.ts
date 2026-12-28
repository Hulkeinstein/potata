import "server-only";
import { Prisma } from "@prisma/client";
import { commerceSchemaReady } from "@/lib/commerce-schema";
import { prisma } from "@/lib/prisma";
import type { CatalogSource } from "./catalog-source";
import { planCatalogSync, type CatalogSyncPlan, type ProductValues } from "./catalog-sync-plan";
import { readMedusaCatalog, type MedusaCatalogError } from "./medusa-catalog";

/** check는 쓰지 않고 차이만 센다. allow-empty는 멈출 이유가 있어도 쓴다. */
export type CatalogSyncMode = "sync" | "check" | "allow-empty";

interface Counts {
  readonly created: number;
  readonly updated: number;
  readonly hidden: number;
}
export type CatalogSyncResult =
  | {
      readonly ok: true;
      readonly value: Counts & Pick<CatalogSyncPlan, "skipped" | "stop" | "refresh" | "visibilityChanged">;
    }
  | {
      readonly ok: false;
      readonly error:
        | { readonly kind: "orders-active" | "busy" }
        | { readonly kind: "medusa"; readonly cause: MedusaCatalogError }
        | (Counts & { readonly kind: "needs-review"; readonly stop: NonNullable<CatalogSyncPlan["stop"]> });
    };

// 같은 DB의 다른 advisory lock과 겹치지 않게 정한 번호. 바꾸면 옛 배포와 새 배포가 서로를 막지 못한다.
const LOCK_ID = 2026122801;
const MEDUSA_TIMEOUT_MS = 8_000;
const TRANSACTION = {
  timeout: 20_000,
  // 기본값 5초면 합이 25초가 되어, 기다리던 Medusa가 답을 받기 전에 끊을 수 있다.
  maxWait: 2_000,
  // 더 높이면 잠금을 얻기 전의 사본을 볼 수 있다.
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
};

/**
 * Medusa의 상품을 potata의 사본에 한 번에 맞춘다.
 * 잠금을 얻은 뒤에 Medusa를 읽어야, 먼저 읽은 옛 값이 나중에 저장되는 일이 없다.
 * 저장 오류는 잡지 않는다. 밖으로 던져야 transaction이 전부 되돌려진다.
 */
export async function syncCatalog(
  source: Pick<CatalogSource, "connection" | "isImageAllowed">,
  mode: CatalogSyncMode,
): Promise<CatalogSyncResult> {
  // 주문은 potata의 재고를 깎는다. 여기서 재고를 덮으면 팔린 수량이 되살아난다.
  if (process.env.COMMERCE_ORDERS_ENABLED === "true") return { ok: false, error: { kind: "orders-active" } };

  return prisma.$transaction(async (tx): Promise<CatalogSyncResult> => {
    const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${LOCK_ID}::bigint) AS locked`;
    if (!lock?.locked) return { ok: false, error: { kind: "busy" } };
    if (commerceSchemaReady() && (await tx.order.findFirst({ where: { reservationStatus: "ACTIVE" }, select: { id: true } }))) {
      return { ok: false, error: { kind: "orders-active" } };
    }

    const catalog = await readMedusaCatalog({ ...source.connection, timeoutMs: MEDUSA_TIMEOUT_MS });
    if (!catalog.ok) return { ok: false, error: { kind: "medusa", cause: catalog.error } };
    const copy = await tx.product.findMany({ select: COPY_SELECT });

    const plan = planCatalogSync({ ...catalog.value, copy, isImageAllowed: source.isImageAllowed });
    const { create, hide, refresh, stop, skipped, visibilityChanged } = plan;
    const counts = { created: create.length, updated: refresh.length - create.length - hide.length, hidden: hide.length };
    if (mode === "sync" && stop) return { ok: false, error: { kind: "needs-review", stop, ...counts } };
    if (mode !== "check") await writePlan(tx, plan);
    return { ok: true, value: { ...counts, skipped, stop, refresh, visibilityChanged } };
  }, TRANSACTION);
}

const COPY_SELECT = {
  id: true,
  name: true,
  brand: true,
  price: true,
  originalPrice: true,
  discountRate: true,
  imageUrl: true,
  images: true,
  category: true,
  description: true,
  descriptionKo: true,
  descriptionEn: true,
  sizes: true,
  colors: true,
  tags: true,
  sizeGuide: true,
  isActive: true,
  variants: { select: { id: true, size: true, color: true, stock: true, isManuallySoldOut: true } },
} satisfies Prisma.ProductSelect;

/**
 * 종류마다 한 번에 쓴다. 서버와 DB의 지역이 멀어 한 줄씩 쓰면 왕복 시간이 쌓이고,
 * 상품이 많을 때 시간 제한을 넘어 갱신이 계속 실패한다.
 */
async function writePlan(tx: Prisma.TransactionClient, plan: CatalogSyncPlan): Promise<void> {
  if (plan.create.length > 0) {
    await tx.product.createMany({ data: plan.create.map(({ id, data }) => ({ ...data, ...toLists(data), id, sizeGuide: toJson(data.sizeGuide) })) });
  }
  // 바뀐 칸만 담겨 있으므로 나머지는 지금 값(o)을 그대로 쓴다. 평점·조회수처럼 potata가 기준인 칸은 SET에 없다.
  if (plan.update.length > 0) {
    await tx.$executeRaw`
      UPDATE "Product" p SET
        "name" = n."name", "brand" = n."brand", "price" = n."price", "originalPrice" = n."originalPrice",
        "discountRate" = n."discountRate", "imageUrl" = n."imageUrl", "images" = n."images", "category" = n."category",
        "description" = n."description", "descriptionKo" = n."descriptionKo", "descriptionEn" = n."descriptionEn",
        "sizes" = n."sizes", "colors" = n."colors", "tags" = n."tags", "sizeGuide" = n."sizeGuide",
        "isActive" = n."isActive", "updatedAt" = now() AT TIME ZONE 'UTC'
      FROM jsonb_to_recordset(${JSON.stringify(plan.update)}::jsonb) AS x("id" text, "data" jsonb)
      JOIN "Product" o ON o."id" = x."id"
      CROSS JOIN LATERAL jsonb_populate_record(o, x."data") n
      WHERE p."id" = o."id"`;
  }
  if (plan.createVariants.length > 0) await tx.productVariant.createMany({ data: [...plan.createVariants] });
  if (plan.updateVariants.length > 0) {
    await tx.$executeRaw`
      UPDATE "ProductVariant" v SET
        "stock" = COALESCE(x."stock", v."stock"),
        "isManuallySoldOut" = COALESCE(x."isManuallySoldOut", v."isManuallySoldOut"),
        "updatedAt" = now() AT TIME ZONE 'UTC'
      FROM jsonb_to_recordset(${JSON.stringify(plan.updateVariants.map(({ id, data }) => ({ id, ...data })))}::jsonb)
        AS x("id" text, "stock" int, "isManuallySoldOut" boolean)
      WHERE v."id" = x."id"`;
  }
  if (plan.hide.length > 0) await tx.product.updateMany({ where: { id: { in: [...plan.hide] } }, data: { isActive: false } });
}

const toLists = ({ images, sizes, colors, tags }: ProductValues) => ({ images: [...images], sizes: [...sizes], colors: [...colors], tags: [...tags] });

/** JSON 칸의 `null`은 「JSON null을 저장」이라는 뜻이라, 비우려면 DB의 빈 값을 따로 적어야 한다. */
const toJson = (value: ProductValues["sizeGuide"]) => (value === null ? Prisma.DbNull : (value as unknown as Prisma.InputJsonValue));
