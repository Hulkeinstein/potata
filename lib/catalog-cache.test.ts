import { beforeEach, describe, expect, it, vi } from "vitest";

const { revalidateTag, revalidatePath } = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("next/cache", () => ({ revalidateTag, revalidatePath }));

import { refreshCatalogPages } from "./catalog-cache";

beforeEach(() => {
  revalidateTag.mockReset();
  revalidatePath.mockReset();
});

describe("refreshCatalogPages", () => {
  it("does nothing when no product changed", () => {
    expect(refreshCatalogPages({ refresh: [], visibilityChanged: false })).toEqual({ ok: true });
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("clears the list once and each changed product page", () => {
    expect(refreshCatalogPages({ refresh: ["1", "2", "3"], visibilityChanged: false })).toEqual({ ok: true });
    expect(revalidateTag.mock.calls).toEqual([["products", { expire: 0 }]]);
    expect(revalidatePath.mock.calls).toEqual([["/product/1"], ["/product/2"], ["/product/3"]]);
  });

  it("clears the HOT ranking when a product appeared or disappeared", () => {
    refreshCatalogPages({ refresh: ["1"], visibilityChanged: true });
    expect(revalidateTag.mock.calls).toEqual([["products", { expire: 0 }], ["hot-products", { expire: 0 }]]);
  });

  it("goes on after a failure and reports how many failed", () => {
    revalidateTag.mockImplementationOnce(() => {
      throw new Error("cache");
    });
    revalidatePath.mockImplementationOnce(() => {
      throw new Error("cache");
    });
    expect(refreshCatalogPages({ refresh: ["1", "2"], visibilityChanged: true })).toEqual({ ok: false, error: { failed: 2 } });
    expect(revalidateTag).toHaveBeenCalledTimes(2);
    expect(revalidatePath).toHaveBeenCalledTimes(2);
  });
});
