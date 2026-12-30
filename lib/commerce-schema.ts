// Keep the app compatible with the pre-commerce production schema until all
// three additive migrations have been verified. Independent of sales shutdown.
export function commerceSchemaReady(): boolean {
  return process.env.COMMERCE_SCHEMA_READY === 'true';
}

export function canPlaceOrders(): boolean {
  return commerceSchemaReady() && process.env.COMMERCE_ORDERS_ENABLED === 'true';
}

export const legacyOrderSelect = {
  id: true, userId: true, items: true, subtotal: true, shipping: true, total: true,
  status: true, idempotencyKey: true, createdAt: true, updatedAt: true,
} as const;
