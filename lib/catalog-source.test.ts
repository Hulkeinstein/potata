// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readCatalogSource } from "./catalog-source";

const FULL = {
  CATALOG_SOURCE: "medusa",
  MEDUSA_URL: "https://shop.example.com",
  MEDUSA_PUBLISHABLE_KEY: "pk_unit_test_value",
  MEDUSA_REGION_ID: "reg_unit",
  CATALOG_SYNC_SECRET: "s".repeat(32),
};

describe("readCatalogSource", () => {
  it.each([undefined, "", "Medusa", "MEDUSA", "medusa ", " medusa", "true", "1"])("is off when the source is %j", (value) => {
    expect(readCatalogSource({ ...FULL, CATALOG_SOURCE: value })).toEqual({ ok: false, error: { kind: "off" } });
  });

  it("returns the connection, the secret and the image rule", () => {
    const result = readCatalogSource({ ...FULL, CATALOG_IMAGE_BASE_URL: "https://img.example.com" });
    if (!result.ok) throw new Error(result.error.kind);
    expect(result.value).toMatchObject({
      connection: { baseUrl: FULL.MEDUSA_URL, publishableKey: FULL.MEDUSA_PUBLISHABLE_KEY, regionId: FULL.MEDUSA_REGION_ID },
      secret: FULL.CATALOG_SYNC_SECRET,
    });
    expect(result.value.isImageAllowed("https://img.example.com/a.png")).toBe(true);
    expect(result.value.isImageAllowed("https://no.example.com/a.png")).toBe(false);
  });

  it("accepts plain http only on this PC", () => {
    expect(readCatalogSource({ ...FULL, MEDUSA_URL: "http://127.0.0.1:9010" }).ok).toBe(true);
  });

  it.each([
    ["MEDUSA_URL", undefined],
    ["MEDUSA_URL", "http://example.com"],
    ["MEDUSA_URL", "http://127.0.0.1.example.com"],
    ["MEDUSA_URL", "http://localhost:9010"],
    ["MEDUSA_URL", "ftp://127.0.0.1"],
    ["MEDUSA_URL", "not an address"],
    ["MEDUSA_PUBLISHABLE_KEY", ""],
    ["MEDUSA_REGION_ID", " "],
    ["CATALOG_SYNC_SECRET", "s".repeat(31)],
    ["CATALOG_IMAGE_BASE_URL", "http://img.example.com"],
  ])("names only %s when its value is %j", (name, value) => {
    expect(readCatalogSource({ ...FULL, [name]: value })).toEqual({ ok: false, error: { kind: "incomplete", names: [name] } });
  });

  it("names every missing setting and never shows a value", () => {
    const result = readCatalogSource({ CATALOG_SOURCE: "medusa", MEDUSA_URL: "http://secret.example.com", CATALOG_SYNC_SECRET: "short-secret" });
    expect(result).toEqual({
      ok: false,
      error: { kind: "incomplete", names: ["MEDUSA_URL", "MEDUSA_PUBLISHABLE_KEY", "MEDUSA_REGION_ID", "CATALOG_SYNC_SECRET"] },
    });
    expect(JSON.stringify(result)).not.toMatch(/secret\.example|short-secret/);
  });
});
