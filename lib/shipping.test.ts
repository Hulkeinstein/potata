import { describe, expect, it } from "vitest";
import { calculateOrderTotals } from "./shipping";
import { getCommerceMessages } from "./i18n/commerce-messages";

describe("AED shipping policy", () => {
  it.each([[100, 30, 130], [499, 30, 529], [500, 0, 500], [501, 0, 501], [719, 0, 719]])(
    "subtotal %s gives shipping %s and total %s", (subtotal, shipping, total) => {
      expect(calculateOrderTotals(subtotal)).toEqual({ shipping, total });
    },
  );
  it("states the inclusive threshold and fee in both languages", () => {
    expect(getCommerceMessages("en").shippingHint).toBe("Shipping AED 30. Free shipping on orders of AED 500 or more.");
    expect(getCommerceMessages("ko").shippingHint).toBe("배송비 AED 30. AED 500 이상 구매 시 무료 배송");
  });
});
