import { canPlaceOrders } from "@/lib/commerce-schema";
import CheckoutClient from "./CheckoutClient";

export const dynamic = "force-dynamic";

export default function CheckoutPage() {
    return <CheckoutClient ordersOpen={canPlaceOrders()} />;
}
