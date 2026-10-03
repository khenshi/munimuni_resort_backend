BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TYPE "BookingType" AS ENUM ('ADVANCE_RESERVATION', 'WALK_IN');
ALTER TABLE "reservations" ADD COLUMN "booking_type" "BookingType" NOT NULL DEFAULT 'ADVANCE_RESERVATION';
ALTER TABLE "reservations" ALTER COLUMN "contact_email" DROP NOT NULL;
ALTER TABLE "guest_profiles" ALTER COLUMN "email" DROP NOT NULL;
CREATE TABLE "payment_evidence" (
  "id" UUID NOT NULL,
  "payment_id" UUID NOT NULL,
  "provider_asset_id" VARCHAR(255) NOT NULL,
  "public_id" VARCHAR(500) NOT NULL,
  "format" VARCHAR(32) NOT NULL,
  "mime_type" VARCHAR(64) NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_evidence_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "payment_evidence_payment_id_key" ON "payment_evidence"("payment_id");
CREATE UNIQUE INDEX "payment_evidence_provider_asset_id_key" ON "payment_evidence"("provider_asset_id");
COMMIT;
