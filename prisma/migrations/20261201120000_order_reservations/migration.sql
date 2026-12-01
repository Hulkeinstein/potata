-- File-scoped atomic DDL; earlier migrations remain committed on failure.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Existing orders retain NONE. Historical stock deductions must not be restored automatically.
CREATE TYPE "OrderReservationStatus" AS ENUM ('NONE', 'ACTIVE', 'RELEASED', 'COMMITTED');
ALTER TABLE "Order" ADD COLUMN "requestHash" TEXT,
  ADD COLUMN "shippingAddress" JSONB,
  ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'AED',
  ADD COLUMN "reservationStatus" "OrderReservationStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "reservationExpiresAt" TIMESTAMP(3),
  ADD COLUMN "reservationReleasedAt" TIMESTAMP(3),
  ADD COLUMN "reservationReleaseReason" TEXT;
DROP INDEX "Order_idempotencyKey_key";
CREATE UNIQUE INDEX "Order_userId_idempotencyKey_key" ON "Order"("userId", "idempotencyKey");
CREATE INDEX "Order_reservationStatus_reservationExpiresAt_idx" ON "Order"("reservationStatus", "reservationExpiresAt");
CREATE TABLE "OrderReservation" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL CHECK ("quantity" > 0),
  CONSTRAINT "OrderReservation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OrderReservation_orderId_variantId_key" ON "OrderReservation"("orderId", "variantId");
CREATE INDEX "OrderReservation_variantId_idx" ON "OrderReservation"("variantId");
ALTER TABLE "OrderReservation" ADD CONSTRAINT "OrderReservation_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderReservation" ADD CONSTRAINT "OrderReservation_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Application uses privileged server-side Prisma, never the public Data API.
ALTER TABLE "OrderReservation" ENABLE ROW LEVEL SECURITY;

COMMIT;
