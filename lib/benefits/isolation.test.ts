import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("benefits pilot isolation", () => {
  it("checkout·order·cart에 쿠폰과 포인트 계산을 연결하지 않는다", () => {
    const checkout = readFileSync("app/checkout/CheckoutClient.tsx", "utf8");
    expect(checkout).toContain("<form");
    const others = ["app/api/orders/route.ts", "app/api/cart/route.ts", "lib/order-service.ts", "lib/payment-service.ts"].map((path) => readFileSync(path, "utf8"));
    const sources = [checkout, ...others].join("\n").toLowerCase();
    expect(sources).not.toContain("couponcampaign");
    expect(sources).not.toContain("pointledger");
    expect(sources).not.toContain("/api/users/me/benefits");
  });

  it("Order는 PENDING 기본값을 유지하고 쿠폰·포인트를 결제에 연결하지 않는다", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const start = schema.indexOf("model Order {");
    const end = schema.indexOf("\n}\n", start);
    const orderModel = schema.slice(start, end);
    expect(orderModel).toContain("status         OrderStatus @default(PENDING)");
    expect(orderModel).not.toMatch(/coupon|point/i);
  });
});
