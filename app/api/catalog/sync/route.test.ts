// @vitest-environment node
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogSyncResult } from "@/lib/catalog-sync";

const { sync, refresh } = vi.hoisted(() => ({ sync: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/catalog-sync", () => ({ syncCatalog: sync }));
vi.mock("@/lib/catalog-cache", () => ({ refreshCatalogPages: refresh }));

import { maxDuration, POST } from "./route";

const SECRET = "test-sync-secret-1234567890123456";
const SETTINGS = {
  CATALOG_SOURCE: "medusa",
  MEDUSA_URL: "https://shop.example.com",
  MEDUSA_PUBLISHABLE_KEY: "pk_unit_test_value",
  MEDUSA_REGION_ID: "reg_unit",
  CATALOG_SYNC_SECRET: SECRET,
  CATALOG_IMAGE_BASE_URL: "",
};
const done = {
  created: 1,
  updated: 2,
  hidden: 0,
  skipped: [{ externalId: "9", reason: "missing-price" }],
  stop: null,
  refresh: ["1", "2", "3"],
  visibilityChanged: true,
} as const;
const succeed = (over: Partial<Extract<CatalogSyncResult, { ok: true }>["value"]> = {}) =>
  sync.mockResolvedValue({ ok: true, value: { ...done, ...over } });

async function call(query = "", { token = `Bearer ${SECRET}`, body }: { token?: string | null; body?: string } = {}) {
  const request = new Request(`https://potata.example/api/catalog/sync${query}`, {
    method: "POST",
    headers: token === null ? {} : { authorization: token },
    body,
  });
  const response = await POST(request as NextRequest);
  return { status: response.status, body: await response.json() };
}

const logs = { info: vi.spyOn(console, "info"), error: vi.spyOn(console, "error"), warn: vi.spyOn(console, "warn") };
const logged = () => JSON.stringify(Object.values(logs).map((spy) => spy.mock.calls));

beforeEach(() => {
  for (const [name, value] of Object.entries(SETTINGS)) vi.stubEnv(name, value);
  sync.mockReset();
  refresh.mockReset().mockReturnValue({ ok: true });
  for (const spy of Object.values(logs)) spy.mockReset().mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/catalog/sync", () => {
  it("answers with counts and the skipped products only", async () => {
    succeed();
    expect(await call()).toEqual({
      status: 200,
      body: { success: true, data: { created: 1, updated: 2, hidden: 0, skipped: [{ externalId: "9", reason: "missing-price" }] } },
    });
    expect(sync).toHaveBeenCalledWith(
      expect.objectContaining({ connection: { baseUrl: SETTINGS.MEDUSA_URL, publishableKey: "pk_unit_test_value", regionId: "reg_unit" } }),
      "sync",
    );
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ refresh: ["1", "2", "3"], visibilityChanged: true }));
  });

  it("does not read the body", async () => {
    succeed();
    expect((await call("", { body: "{broken" })).status).toBe(200);
  });

  it("only counts in check mode and leaves the pages alone", async () => {
    succeed({ stop: "all-stock-zero" });
    const { status, body } = await call("?mode=check");
    expect({ status, stop: body.data.stop }).toEqual({ status: 200, stop: "all-stock-zero" });
    expect(sync).toHaveBeenCalledWith(expect.anything(), "check");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("passes on allow-empty", async () => {
    succeed();
    expect((await call("?mode=allow-empty")).status).toBe(200);
    expect(sync).toHaveBeenCalledWith(expect.anything(), "allow-empty");
    expect(refresh).toHaveBeenCalledOnce();
  });

  describe("does no work", () => {
    afterEach(() => {
      expect(sync).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
    });

    it("when it is off, without a log", async () => {
      vi.stubEnv("CATALOG_SOURCE", "");
      expect((await call()).status).toBe(503);
      expect(logged()).toBe("[[],[],[]]");
    });

    it("when a setting is missing, and names it only in the log", async () => {
      vi.stubEnv("MEDUSA_REGION_ID", "");
      vi.stubEnv("CATALOG_SYNC_SECRET", "short-secret");
      const { status, body } = await call();
      expect(status).toBe(503);
      expect(JSON.stringify(body)).not.toMatch(/MEDUSA|SECRET/);
      expect(logged()).toMatch(/MEDUSA_REGION_ID\/CATALOG_SYNC_SECRET/);
      expect(logged()).not.toContain("short-secret");
    });

    it.each([
      ["nothing", null],
      ["an empty value", ""],
      ["another length", `Bearer ${SECRET}x`],
      ["the same length", `Bearer ${"x".repeat(SECRET.length)}`],
      ["the secret without Bearer", SECRET],
    ])("when the caller sends %s, without a log", async (_name, token) => {
      expect((await call("?mode=wrong", { token })).status).toBe(401);
      expect(logged()).toBe("[[],[],[]]");
    });

    it.each(["?mode=force", "?mode=", "?mode=sync", "?mode=check&mode=check", "?mode=check&mode=allow-empty"])("for the query %s", async (query) => {
      expect((await call(query)).status).toBe(400);
    });
  });

  it.each([
    [{ kind: "busy" }, 503, "SYNC_BUSY"],
    [{ kind: "medusa", cause: { kind: "unavailable" } }, 502, "MEDUSA_UNAVAILABLE"],
    [{ kind: "medusa", cause: { kind: "http", status: 401 } }, 502, "MEDUSA_UNAVAILABLE"],
    [{ kind: "orders-active" }, 409, "ORDERS_ACTIVE"],
  ] as const)("turns %j into %i %s and leaves the pages alone", async (error, status, code) => {
    sync.mockResolvedValue({ ok: false, error });
    expect(await call()).toMatchObject({ status, body: { success: false, code } });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("reports why a review is needed, with the counts", async () => {
    sync.mockResolvedValue({ ok: false, error: { kind: "needs-review", stop: "all-products-gone", created: 0, updated: 0, hidden: 9 } });
    expect(await call()).toMatchObject({
      status: 409,
      body: { code: "SYNC_NEEDS_REVIEW", data: { stop: "all-products-gone", created: 0, updated: 0, hidden: 9 } },
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("answers 500 without the message when saving throws", async () => {
    sync.mockRejectedValue(Object.assign(new Error("private detail"), { code: "P2002" }));
    const { status, body } = await call();
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("private detail");
    expect(logged()).toContain("P2002");
    expect(logged()).not.toContain("private detail");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("answers 500 when the pages could not be cleared", async () => {
    succeed();
    refresh.mockReturnValue({ ok: false, error: { failed: 2 } });
    expect((await call()).status).toBe(500);
  });

  it("may run for 60 seconds", () => {
    expect(maxDuration).toBe(60);
  });
});
