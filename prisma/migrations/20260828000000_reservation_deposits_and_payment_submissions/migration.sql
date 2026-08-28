ALTER TYPE "ReservationStatus" ADD VALUE 'EXPIRED';

CREATE TYPE "PaymentSubmissionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

ALTER TABLE "reservations"
ADD COLUMN "deposit_percentage" SMALLINT,
ADD COLUMN "required_deposit_amount" DECIMAL(12,2),
ADD COLUMN "payment_deadline" TIMESTAMPTZ(3),
ADD COLUMN "confirmed_at" TIMESTAMPTZ(3),
ADD COLUMN "expired_at" TIMESTAMPTZ(3);

UPDATE "reservations"
SET
  "deposit_percentage" = 50,
  "required_deposit_amount" = ROUND("total_amount" * 0.50, 2),
  "payment_deadline" = CASE
    WHEN "status" = 'PENDING' THEN CURRENT_TIMESTAMP + INTERVAL '24 hours'
    ELSE "created_at" + INTERVAL '24 hours'
  END;

ALTER TABLE "reservations"
ALTER COLUMN "deposit_percentage" SET NOT NULL,
ALTER COLUMN "required_deposit_amount" SET NOT NULL,
ALTER COLUMN "payment_deadline" SET NOT NULL;

UPDATE "reservations"
SET "confirmed_at" = "updated_at"
WHERE "status" = 'CONFIRMED';

ALTER TABLE "reservations"
ADD CONSTRAINT "reservations_deposit_percentage_check"
CHECK ("deposit_percentage" BETWEEN 1 AND 100),
ADD CONSTRAINT "reservations_required_deposit_amount_check"
CHECK (
  "required_deposit_amount" > 0
  AND "required_deposit_amount" <= "total_amount"
),
ADD CONSTRAINT "reservations_payment_deadline_check"
CHECK ("payment_deadline" > "created_at"),
ADD CONSTRAINT "reservations_lifecycle_timestamps_check"
CHECK (
  ("status" <> 'CONFIRMED' OR "confirmed_at" IS NOT NULL)
  AND ("status" <> 'EXPIRED' OR "expired_at" IS NOT NULL)
);

CREATE TABLE "payment_submissions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "reservation_id" UUID NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "external_reference" VARCHAR(150),
  "proof_provider_asset_id" VARCHAR(255) NOT NULL,
  "proof_public_id" VARCHAR(500) NOT NULL,
  "proof_format" VARCHAR(32) NOT NULL,
  "proof_mime_type" VARCHAR(64) NOT NULL,
  "proof_width" INTEGER NOT NULL,
  "proof_height" INTEGER NOT NULL,
  "proof_size_bytes" INTEGER NOT NULL,
  "status" "PaymentSubmissionStatus" NOT NULL DEFAULT 'PENDING',
  "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewed_at" TIMESTAMPTZ(3),
  "reviewed_by_user_id" UUID,
  "rejection_reason" VARCHAR(500),
  "payment_id" UUID,
  "idempotency_key" UUID,
  "idempotency_fingerprint" VARCHAR(64),
  CONSTRAINT "payment_submissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_submissions_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "payment_submissions_proof_dimensions_check" CHECK (
    "proof_width" > 0 AND "proof_height" > 0 AND "proof_size_bytes" > 0
  ),
  CONSTRAINT "payment_submissions_idempotency_check" CHECK (
    ("idempotency_key" IS NULL AND "idempotency_fingerprint" IS NULL)
    OR ("idempotency_key" IS NOT NULL AND "idempotency_fingerprint" IS NOT NULL)
  ),
  CONSTRAINT "payment_submissions_review_check" CHECK (
    ("status" = 'PENDING' AND "reviewed_at" IS NULL AND "reviewed_by_user_id" IS NULL AND "rejection_reason" IS NULL AND "payment_id" IS NULL)
    OR ("status" = 'APPROVED' AND "reviewed_at" IS NOT NULL AND "reviewed_by_user_id" IS NOT NULL AND "rejection_reason" IS NULL AND "payment_id" IS NOT NULL)
    OR ("status" = 'REJECTED' AND "reviewed_at" IS NOT NULL AND "reviewed_by_user_id" IS NOT NULL AND "rejection_reason" IS NOT NULL AND "payment_id" IS NULL)
  )
);

CREATE UNIQUE INDEX "payment_submissions_proof_provider_asset_id_key"
ON "payment_submissions"("proof_provider_asset_id");
CREATE UNIQUE INDEX "payment_submissions_payment_id_key"
ON "payment_submissions"("payment_id");
CREATE UNIQUE INDEX "payment_submissions_idempotency_key_key"
ON "payment_submissions"("idempotency_key");
CREATE INDEX "payment_submissions_reservation_id_submitted_at_idx"
ON "payment_submissions"("reservation_id", "submitted_at");
CREATE INDEX "payment_submissions_status_submitted_at_idx"
ON "payment_submissions"("status", "submitted_at");
CREATE INDEX "payment_submissions_reviewed_by_user_id_reviewed_at_idx"
ON "payment_submissions"("reviewed_by_user_id", "reviewed_at");
CREATE INDEX "reservations_status_payment_deadline_idx"
ON "reservations"("status", "payment_deadline");

ALTER TABLE "payment_submissions"
ADD CONSTRAINT "payment_submissions_reservation_id_fkey"
FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_submissions"
ADD CONSTRAINT "payment_submissions_reviewed_by_user_id_fkey"
FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_submissions"
ADD CONSTRAINT "payment_submissions_payment_id_fkey"
FOREIGN KEY ("payment_id") REFERENCES "payments"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
