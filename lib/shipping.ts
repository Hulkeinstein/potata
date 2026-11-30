/** All amounts are AED major units, matching Product.price and Order snapshots. */
export const SHIPPING_FEE_AED = 30;
export const FREE_SHIPPING_THRESHOLD_AED = 500;

export function calculateOrderTotals(subtotal: number) {
  const shipping = subtotal >= FREE_SHIPPING_THRESHOLD_AED ? 0 : SHIPPING_FEE_AED;
  return { shipping, total: subtotal + shipping };
}
