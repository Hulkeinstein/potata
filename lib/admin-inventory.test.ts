import { describe, expect, it } from "vitest";
import { parseAdminInventoryQuery } from "@/lib/admin-inventory";

describe("admin inventory query", () => {
  it("uses a safe low-stock filter and positive page", () => {
    const parsed = parseAdminInventoryQuery(new URLSearchParams("filter=low-stock&page=2&q=Potata"));
    expect(parsed).toEqual({ filter: "low-stock", query: "Potata", page: 2, pageSize: 25 });
  });

  it("falls back to all for unsupported filters and pages", () => {
    const parsed = parseAdminInventoryQuery(new URLSearchParams("filter=hidden&page=0"));
    expect(parsed).toEqual({ filter: "all", query: "", page: 1, pageSize: 25 });
  });

  it.each(["2junk", "1.5", "1e3", "0x10", "-1", "Infinity", "9007199254740992"])("rejects a malformed or unsafe page %s", (page) => {
    expect(parseAdminInventoryQuery(new URLSearchParams({ page })).page).toBe(1);
  });

  it("bounds a valid page and normalizes the same search value used by the screen", () => {
    expect(parseAdminInventoryQuery(new URLSearchParams({ page: " 20001 ", q: `  ${"가".repeat(110)}  ` }))).toEqual({ filter: "all", page: 10000, pageSize: 25, query: "가".repeat(100) });
  });
});
