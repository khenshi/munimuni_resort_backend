BEGIN;

CREATE TABLE "resort_payment_accounts" (
  "id" UUID NOT NULL,
  "institution" VARCHAR(100) NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "account_name" VARCHAR(150) NOT NULL,
  "account_number" VARCHAR(100) NOT NULL,
  "instructions" VARCHAR(2000),
  "position" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "resort_payment_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "resort_payment_accounts_method_check" CHECK ("method" IN ('BANK_TRANSFER', 'E_WALLET')),
  CONSTRAINT "resort_payment_accounts_position_check" CHECK ("position" >= 0),
  CONSTRAINT "resort_payment_accounts_details_check" CHECK (length(trim("institution")) > 0 AND length(trim("account_name")) > 0 AND length(trim("account_number")) > 0)
);
CREATE INDEX "resort_payment_accounts_is_active_position_idx" ON "resort_payment_accounts"("is_active", "position");
CREATE TABLE "resort_payment_account_qrs" (
  "account_id" UUID NOT NULL,
  "provider_asset_id" VARCHAR(255) NOT NULL,
  "public_id" VARCHAR(255) NOT NULL,
  "secure_url" VARCHAR(2048) NOT NULL,
  "format" VARCHAR(20) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "resort_payment_account_qrs_pkey" PRIMARY KEY ("account_id"),
  CONSTRAINT "resort_payment_account_qrs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "resort_payment_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "resort_payment_account_qrs_dimensions_check" CHECK ("width" > 0 AND "height" > 0 AND "size_bytes" > 0 AND "size_bytes" <= 5242880)
);
CREATE UNIQUE INDEX "resort_payment_account_qrs_public_id_key" ON "resort_payment_account_qrs"("public_id");
ALTER TABLE "booking_payment_requests" ALTER COLUMN "method" DROP NOT NULL;
ALTER TABLE "payment_submissions" ALTER COLUMN "method" DROP NOT NULL;
ALTER TABLE "payments" ADD COLUMN "receiving_account_id" UUID, ADD COLUMN "receiving_account_snapshot" JSONB;
ALTER TABLE "payments" ADD CONSTRAINT "payments_receiving_account_id_fkey" FOREIGN KEY ("receiving_account_id") REFERENCES "resort_payment_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_receiving_account_snapshot_check" CHECK (
  ("receiving_account_id" IS NULL AND "receiving_account_snapshot" IS NULL)
  OR ("receiving_account_id" IS NOT NULL AND "receiving_account_snapshot" IS NOT NULL
      AND jsonb_typeof("receiving_account_snapshot") = 'object'
      AND "receiving_account_snapshot"->>'method' IS NOT NULL
      AND "receiving_account_snapshot"->>'method' = "method"::text)
);
CREATE INDEX "payments_receiving_account_id_idx" ON "payments"("receiving_account_id");

ALTER TABLE "booking_payment_requests" DROP CONSTRAINT "booking_payment_requests_amounts_check";
ALTER TABLE "booking_payment_requests" ADD CONSTRAINT "booking_payment_requests_amounts_check" CHECK (
  "amount" > 0 AND "total_amount" > 0 AND "quoted_total_amount" > 0
  AND ("status" NOT IN ('PENDING_REVIEW', 'APPROVED')
       OR ("amount" = "required_initial_amount" AND "quoted_total_amount" = "total_amount"))
);

ALTER TABLE "reservations" DROP CONSTRAINT "reservations_payment_deadline_check";
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_payment_deadline_check" CHECK (
  ("payment_deadline" IS NOT NULL AND "payment_deadline" > "created_at")
  OR ("payment_deadline" IS NULL AND "status" IN ('CONFIRMED', 'CANCELLED', 'CHECKED_IN', 'CHECKED_OUT')
      AND (("deposit_percentage" = 100 AND "required_deposit_amount" = "total_amount")
           OR ("payment_option" = 'DOWNPAYMENT' AND "deposit_percentage" BETWEEN 1 AND 99
               AND "required_deposit_amount" = ROUND("total_amount" * "deposit_percentage" / 100, 2))))
);

COMMIT;
