-- AlterTable
ALTER TABLE "reservations" ALTER COLUMN "payment_deadline" DROP NOT NULL;

-- Paid-at-creation reservations have no unpaid payment window. Legacy pending
-- reservations keep their real deadlines; never invent a deadline for paid ones.
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_payment_deadline_check";
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_payment_deadline_check" CHECK (
    ("payment_deadline" IS NOT NULL AND "payment_deadline" > "created_at")
    OR ("payment_deadline" IS NULL AND "status" IN ('CONFIRMED', 'CANCELLED')
        AND "deposit_percentage" = 100 AND "required_deposit_amount" = "total_amount")
);

-- AlterTable
ALTER TABLE "booking_payment_requests" ADD COLUMN     "payment_id" UUID;

ALTER TABLE "booking_payment_requests" DROP CONSTRAINT "booking_payment_requests_review_check";
ALTER TABLE "booking_payment_requests" ADD CONSTRAINT "booking_payment_requests_review_check" CHECK (
    ("status" = 'PENDING_REVIEW' AND "conflict" IS NULL
     AND "reviewed_at" IS NULL AND "reviewed_by_user_id" IS NULL
     AND "rejection_reason" IS NULL AND "reservation_id" IS NULL AND "payment_id" IS NULL)
    OR ("status" = 'REQUIRES_RECONCILIATION' AND "conflict" IS NOT NULL
     AND "reviewed_at" IS NULL AND "reviewed_by_user_id" IS NULL
     AND "rejection_reason" IS NULL AND "reservation_id" IS NULL AND "payment_id" IS NULL)
    OR ("status" = 'APPROVED' AND "conflict" IS NULL
     AND "reviewed_at" IS NOT NULL AND "reviewed_by_user_id" IS NOT NULL
     AND "rejection_reason" IS NULL AND "reservation_id" IS NOT NULL AND "payment_id" IS NOT NULL)
    OR ("status" = 'REJECTED' AND "reviewed_at" IS NOT NULL
     AND "reviewed_by_user_id" IS NOT NULL AND "rejection_reason" IS NOT NULL
     AND length(btrim("rejection_reason")) > 0 AND "reservation_id" IS NULL AND "payment_id" IS NULL)
);

-- CreateIndex
CREATE UNIQUE INDEX "booking_payment_requests_payment_id_key" ON "booking_payment_requests"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "booking_payment_requests_payment_id_reservation_id_key" ON "booking_payment_requests"("payment_id", "reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_id_reservation_id_key" ON "payments"("id", "reservation_id");

-- AddForeignKey
ALTER TABLE "booking_payment_requests" ADD CONSTRAINT "booking_payment_requests_payment_id_reservation_id_fkey" FOREIGN KEY ("payment_id", "reservation_id") REFERENCES "payments"("id", "reservation_id") ON DELETE RESTRICT ON UPDATE CASCADE;
