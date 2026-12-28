// @vitest-environment node
import { matchRemotePattern } from "next/dist/shared/lib/match-remote-pattern";
import { describe, expect, it } from "vitest";
import { catalogImageConfig, createImageCheck, parseImageBaseUrl } from "./catalog-image-source";

const STORE = "https://img.example.com/shop";
const LOCAL = { CATALOG_SOURCE: "medusa", MEDUSA_URL: "http://127.0.0.1:9010" };
const TODAY = [
  { protocol: "https", hostname: "images.unsplash.com" },
  { protocol: "https", hostname: "api.dicebear.com" },
  { protocol: "https", hostname: "kream-phinf.pstatic.net" },
  { protocol: "https", hostname: "ptosrqkdatrygksyuvpm.supabase.co", pathname: "/storage/v1/object/public/**" },
  { protocol: "https", hostname: "lh3.googleusercontent.com" },
];

describe("catalogImageConfig", () => {
  it.each([
    ["nothing is set", {}],
    ["values are empty", { CATALOG_SOURCE: "", MEDUSA_URL: "", CATALOG_IMAGE_BASE_URL: "" }],
    ["the source is off", { MEDUSA_URL: LOCAL.MEDUSA_URL }],
    ["the address is not this PC", { CATALOG_SOURCE: "medusa", MEDUSA_URL: "https://shop.example.com" }],
    ["the address only looks like this PC", { CATALOG_SOURCE: "medusa", MEDUSA_URL: "http://127.0.0.1.example.com" }],
    ["the address is not http", { CATALOG_SOURCE: "medusa", MEDUSA_URL: "https://127.0.0.1:9010" }],
    ["the address is broken", { CATALOG_SOURCE: "medusa", MEDUSA_URL: "127.0.0.1" }],
  ])("keeps the current image settings when %s", (_name, env) => {
    expect(catalogImageConfig(env)).toStrictEqual({ remotePatterns: TODAY });
  });

  it("adds only the static folder of the Medusa on this PC", () => {
    expect(catalogImageConfig(LOCAL)).toStrictEqual({
      remotePatterns: [...TODAY, { protocol: "http", hostname: "127.0.0.1", port: "9010", pathname: "/static/**" }],
      dangerouslyAllowLocalIP: true,
    });
  });

  it("adds one photo store and nothing else for a production shaped setting", () => {
    const env = { CATALOG_SOURCE: "medusa", MEDUSA_URL: "https://shop.example.com", CATALOG_IMAGE_BASE_URL: STORE };
    expect(catalogImageConfig(env)).toStrictEqual({
      remotePatterns: [...TODAY, { protocol: "https", hostname: "img.example.com", pathname: "/shop/**" }],
    });
  });

  it.each([
    "http://img.example.com",
    "https://*.example.com",
    "https://img.example.com/*",
    "https://img.example.com/a/../b",
    "https://img.example.com//shop",
    "https://user:pass-word@img.example.com",
    "https://img.example.com?token=pass-word",
    "https://img.example.com/#pass-word",
    "https://img.example.com:8443/shop",
    "img.example.com",
  ])("stops the build for the photo store %s without showing the value", (raw) => {
    expect(parseImageBaseUrl(raw)).toEqual({ ok: false });
    const run = () => catalogImageConfig({ CATALOG_IMAGE_BASE_URL: raw });
    expect(run).toThrow(/^CATALOG_IMAGE_BASE_URL/);
    expect(run).not.toThrow(/example|pass-word/);
  });
});

describe("createImageCheck", () => {
  const production = { CATALOG_SOURCE: "medusa", MEDUSA_URL: "https://shop.example.com", CATALOG_IMAGE_BASE_URL: STORE };
  const cases: [Record<string, string>, string, boolean][] = [
    [production, "https://img.example.com/shop/a.jpg", true],
    [production, "https://img.example.com/shop/2026/%C3%AD%C2%95%C2%9C%20(1).png", true],
    [production, "https://img.example.com/shop2/a.jpg", false],
    [production, "https://img.example.com/a.jpg", false],
    [production, "https://img.example.com/shop/../a.jpg", false],
    [production, "https://other.example.com/shop/a.jpg", false],
    [production, "http://img.example.com/shop/a.jpg", false],
    [production, "http://127.0.0.1:9010/static/a.jpg", false],
    [production, "https://kream-phinf.pstatic.net/a/b.png", true],
    [production, "https://kream-phinf.pstatic.net.example.com/b.png", false],
    [production, "https://ptosrqkdatrygksyuvpm.supabase.co/storage/v1/object/public/product-images/a.png", true],
    [production, "https://ptosrqkdatrygksyuvpm.supabase.co/storage/v1/object/sign/a.png", false],
    [LOCAL, "http://127.0.0.1:9010/static/1-%C3%AD%20a.png", true],
    [LOCAL, "http://127.0.0.1:9010/admin/a.png", false],
    [LOCAL, "http://127.0.0.1:9011/static/a.png", false],
    [LOCAL, "http://localhost:9010/static/a.png", false],
  ];

  it.each(cases)("with %j reads %s as %s, like Next does", (env, url, allowed) => {
    expect(createImageCheck(env)(url)).toBe(allowed);
    const { remotePatterns } = catalogImageConfig(env);
    expect(remotePatterns.some((pattern) => matchRemotePattern(pattern, new URL(url)))).toBe(allowed);
  });

  it.each([
    ["/products/a.jpg", true],
    ["/products/set/a-1.png", true],
    ["/products/../a.jpg", false],
    ["/products/%2e%2e/a.jpg", false],
    ["/products//example.com/a.jpg", false],
    ["/products/\\example.com", false],
    ["/products/", false],
    ["/products/a.png?v=2", false],
    ["/products/a.png#top", false],
    ["/other/a.jpg", false],
    ["//example.com/a.jpg", false],
    ["products/a.jpg", false],
    ["data:image/png;base64,AAAA", false],
    ["javascript:alert(1)", false],
    ["", false],
  ])("reads the address %s inside potata as %s", (url, allowed) => {
    expect(createImageCheck(production)(url)).toBe(allowed);
  });
});
