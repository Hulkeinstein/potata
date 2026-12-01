-- File-scoped atomic DDL; earlier migrations remain committed on failure.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Administrative observations only. Never changes payment/order/inventory state.
CREATE TYPE "PaymentReviewStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'REVIEWED');
ALTER TABLE "PaymentAttempt" ADD COLUMN "reviewStatus" "PaymentReviewStatus" NOT NULL DEFAULT 'OPEN',
 ADD COLUMN "reviewRevision" INTEGER NOT NULL DEFAULT 0 CHECK ("reviewRevision" >= 0);
CREATE INDEX "PaymentAttempt_reviewStatus_updatedAt_idx" ON "PaymentAttempt"("reviewStatus", "updatedAt");
CREATE TABLE "PaymentReviewRecord" (
 "id" TEXT NOT NULL,
 "attemptId" TEXT NOT NULL,
 "actorId" TEXT NOT NULL,
 "actorName" TEXT NOT NULL,
 "disposition" "PaymentReviewStatus" NOT NULL,
 "previousStatus" "PaymentReviewStatus" NOT NULL,
 "note" TEXT NOT NULL,
 "reference" TEXT,
 "expectedRevision" INTEGER NOT NULL CHECK ("expectedRevision" >= 0),
 "idempotencyKey" TEXT NOT NULL,
 "requestHash" TEXT NOT NULL,
 "paymentStatus" "PaymentAttemptStatus" NOT NULL,
 "orderStatus" "OrderStatus" NOT NULL,
 "reservationStatus" "OrderReservationStatus" NOT NULL,
 "reviewReason" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "PaymentReviewRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PaymentReviewRecord_actorId_idempotencyKey_key" ON "PaymentReviewRecord"("actorId", "idempotencyKey");
CREATE INDEX "PaymentReviewRecord_attemptId_createdAt_id_idx" ON "PaymentReviewRecord"("attemptId", "createdAt", "id");
ALTER TABLE "PaymentReviewRecord" ADD CONSTRAINT "PaymentReviewRecord_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentReviewRecord" ADD CONSTRAINT "PaymentReviewRecord_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentReviewRecord" ENABLE ROW LEVEL SECURITY;

COMMIT;
