import { revalidatePath, revalidateTag } from "next/cache";
import type { CatalogSyncPlan } from "./catalog-sync-plan";

export type RefreshResult = { readonly ok: true } | { readonly ok: false; readonly error: { readonly failed: number } };

/** 저장이 확정된 뒤 바뀐 상품의 화면을 비운다. */
export function refreshCatalogPages({
  refresh,
  visibilityChanged,
}: Pick<CatalogSyncPlan, "refresh" | "visibilityChanged">): RefreshResult {
  if (refresh.length === 0) return { ok: true };
  const steps = [
    () => revalidateTag("products", { expire: 0 }),
    ...(visibilityChanged ? [() => revalidateTag("hot-products", { expire: 0 })] : []),
    ...refresh.map((id) => () => revalidatePath(`/product/${id}`)),
  ];
  let failed = 0;
  for (const step of steps) {
    // 하나가 실패해도 나머지 상품의 화면은 비워야 하므로 맨 바깥이 아니라 여기서 받는다.
    try {
      step();
    } catch {
      failed += 1;
    }
  }
  return failed === 0 ? { ok: true } : { ok: false, error: { failed } };
}
