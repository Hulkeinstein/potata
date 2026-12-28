import "server-only";
import { createImageCheck, parseImageBaseUrl } from "./catalog-image-source";
import type { MedusaCatalogConfig } from "./medusa-catalog";

export const MIN_SECRET_LENGTH = 32;

export interface CatalogSource {
  readonly connection: Omit<MedusaCatalogConfig, "timeoutMs">;
  readonly secret: string;
  readonly isImageAllowed: (url: string) => boolean;
}
export type CatalogSourceResult =
  | { readonly ok: true; readonly value: CatalogSource }
  | {
      readonly ok: false;
      /** names는 없거나 형식이 틀린 설정의 이름이다. 값은 담지 않는다. */
      readonly error: { readonly kind: "off" } | { readonly kind: "incomplete"; readonly names: readonly string[] };
    };

/** Medusa를 상품의 기준으로 쓰는 설정을 읽는다. 정확히 `medusa`일 때만 켜진다. */
export function readCatalogSource(env: Readonly<Record<string, string | undefined>> = process.env): CatalogSourceResult {
  if (env.CATALOG_SOURCE !== "medusa") return { ok: false, error: { kind: "off" } };

  const baseUrl = env.MEDUSA_URL ?? "";
  const publishableKey = env.MEDUSA_PUBLISHABLE_KEY?.trim() ?? "";
  const regionId = env.MEDUSA_REGION_ID?.trim() ?? "";
  const secret = env.CATALOG_SYNC_SECRET ?? "";
  const imageBaseUrl = env.CATALOG_IMAGE_BASE_URL;
  const names = [
    ...(isMedusaUrl(baseUrl) ? [] : ["MEDUSA_URL"]),
    ...(publishableKey ? [] : ["MEDUSA_PUBLISHABLE_KEY"]),
    ...(regionId ? [] : ["MEDUSA_REGION_ID"]),
    ...(secret.length >= MIN_SECRET_LENGTH ? [] : ["CATALOG_SYNC_SECRET"]),
    ...(!imageBaseUrl || parseImageBaseUrl(imageBaseUrl).ok ? [] : ["CATALOG_IMAGE_BASE_URL"]),
  ];
  if (names.length > 0) return { ok: false, error: { kind: "incomplete", names } };
  return { ok: true, value: { connection: { baseUrl, publishableKey, regionId }, secret, isImageAllowed: createImageCheck(env) } };
}

/** 읽기 key가 암호화되지 않은 채 밖으로 나가지 않게, http는 이 PC에서만 받는다. */
function isMedusaUrl(raw: string): boolean {
  if (!URL.canParse(raw)) return false;
  const { protocol, hostname } = new URL(raw);
  return protocol === "https:" || (protocol === "http:" && hostname === "127.0.0.1");
}
