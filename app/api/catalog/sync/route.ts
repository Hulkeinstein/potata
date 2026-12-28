import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { INTERNAL_ERROR_MESSAGE } from "@/lib/api-errors";
import { refreshCatalogPages } from "@/lib/catalog-cache";
import { readCatalogSource } from "@/lib/catalog-source";
import { syncCatalog, type CatalogSyncMode } from "@/lib/catalog-sync";
import { logServerError, logServerInfo } from "@/lib/server-log";

export const maxDuration = 60;

const fail = (status: number, code: string, error: string, data?: object) =>
  NextResponse.json({ success: false, code, error, ...(data ? { data } : {}) }, { status });

/** Medusa가 상품이 바뀌었을 때와 정해진 시간마다 부른다. 상품은 받지 않고 potata가 직접 읽는다. */
export async function POST(req: NextRequest) {
  const source = readCatalogSource();
  if (!source.ok) {
    if (source.error.kind === "incomplete") logServerInfo("[catalog sync] settings missing", { names: source.error.names.join("/") });
    return fail(503, "SYNC_UNAVAILABLE", "Catalog sync is not configured.");
  }
  if (!isAuthorized(req, source.value.secret)) return fail(401, "UNAUTHORIZED", "Unauthorized");
  const mode = readMode(req);
  if (!mode) return fail(400, "INVALID_MODE", "Unknown mode.");

  try {
    const result = await syncCatalog(source.value, mode);
    if (!result.ok) return refuse(result.error);

    const { created, updated, hidden, skipped, stop } = result.value;
    logServerInfo("[catalog sync] done", { mode, created, updated, hidden, skipped: skipped.length });
    if (mode === "check") return NextResponse.json({ success: true, data: { created, updated, hidden, skipped, stop } });

    const refreshed = refreshCatalogPages(result.value);
    if (!refreshed.ok) {
      logServerInfo("[catalog sync] pages not cleared", { failed: refreshed.error.failed });
      return fail(500, "REFRESH_FAILED", INTERNAL_ERROR_MESSAGE);
    }
    return NextResponse.json({ success: true, data: { created, updated, hidden, skipped } });
  } catch (error) {
    logServerError("[catalog sync] failed", error);
    return fail(500, "SYNC_FAILED", INTERNAL_ERROR_MESSAGE);
  }
}

function isAuthorized(req: NextRequest, secret: string): boolean {
  const actual = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function readMode(req: NextRequest): CatalogSyncMode | null {
  const modes = new URL(req.url).searchParams.getAll("mode");
  if (modes.length === 0) return "sync";
  const [mode] = modes;
  return modes.length === 1 && (mode === "check" || mode === "allow-empty") ? mode : null;
}

type SyncError = Extract<Awaited<ReturnType<typeof syncCatalog>>, { ok: false }>["error"];

function refuse(error: SyncError): NextResponse {
  switch (error.kind) {
    case "busy":
      return fail(503, "SYNC_BUSY", "Another sync is running.");
    case "orders-active":
      logServerInfo("[catalog sync] refused", { reason: error.kind });
      return fail(409, "ORDERS_ACTIVE", "Orders are open.");
    case "needs-review": {
      const { stop, created, updated, hidden } = error;
      logServerInfo("[catalog sync] refused", { reason: stop, created, updated, hidden });
      return fail(409, "SYNC_NEEDS_REVIEW", "The change needs a review.", { stop, created, updated, hidden });
    }
    case "medusa": {
      const { cause } = error;
      logServerInfo("[catalog sync] medusa not read", { reason: cause.kind, ...(cause.kind === "http" ? { status: cause.status } : {}) });
      return fail(502, "MEDUSA_UNAVAILABLE", "Medusa could not be read.");
    }
  }
}
