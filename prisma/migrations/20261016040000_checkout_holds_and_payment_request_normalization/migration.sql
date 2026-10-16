BEGIN;

ALTER TABLE "resort_settings"
  ADD COLUMN "checkout_hold_minutes" INTEGER NOT NULL DEFAULT 10,
  ADD CONSTRAINT "resort_settings_checkout_hold_minutes_check" CHECK ("checkout_hold_minutes" BETWEEN 1 AND 60);

CREATE TYPE "BookingPaymentRejectionCode" AS ENUM (
  'PAYMENT_WINDOW_EXPIRED',
  'AMOUNT_MISMATCH',
  'INVENTORY_UNAVAILABLE',
  'PAYMENT_PROOF_INVALID',
  'PRICE_CHANGED'
);

CREATE TYPE "CheckoutHoldStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'CONVERTED');

CREATE TABLE "checkout_holds" (
  "id" UUID NOT NULL,
  "reference" VARCHAR(40) NOT NULL,
  "status" "CheckoutHoldStatus" NOT NULL DEFAULT 'ACTIVE',
  "package_id" UUID NOT NULL,
  "package_type" "PackageType" NOT NULL,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "guest_count" INTEGER NOT NULL,
  "contact_email" VARCHAR(320) NOT NULL,
  "booking_snapshot" JSONB NOT NULL,
  "total_amount" DECIMAL(12,2) NOT NULL,
  "payment_option" "BookingPaymentOption" NOT NULL DEFAULT 'FULL',
  "downpayment_percentage" SMALLINT NOT NULL,
  "required_initial_amount" DECIMAL(12,2) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "expired_at" TIMESTAMPTZ(3),
  "converted_at" TIMESTAMPTZ(3),
  "idempotency_key" UUID NOT NULL,
  "idempotency_fingerprint" VARCHAR(64) NOT NULL,
  CONSTRAINT "checkout_holds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "checkout_holds_reference_key" UNIQUE ("reference"),
  CONSTRAINT "checkout_holds_idempotency_key_key" UNIQUE ("idempotency_key"),
  CONSTRAINT "checkout_holds_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "checkout_holds_dates_check" CHECK ("end_date" >= "start_date"),
  CONSTRAINT "checkout_holds_guest_count_check" CHECK ("guest_count" BETWEEN 1 AND 1000),
  CONSTRAINT "checkout_holds_amounts_check" CHECK (
    "total_amount" > 0 AND "required_initial_amount" > 0 AND
    "required_initial_amount" <= "total_amount" AND
    "downpayment_percentage" BETWEEN 1 AND 99
  ),
  CONSTRAINT "checkout_holds_snapshot_check" CHECK (jsonb_typeof("booking_snapshot") = 'object'),
  CONSTRAINT "checkout_holds_reference_check" CHECK ("reference" ~ '^HOLD-[A-F0-9]{16}$'),
  CONSTRAINT "checkout_holds_email_check" CHECK ("contact_email" = lower(btrim("contact_email"))),
  CONSTRAINT "checkout_holds_fingerprint_check" CHECK ("idempotency_fingerprint" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "checkout_holds_expiry_check" CHECK ("expires_at" > "created_at")
);

CREATE INDEX "checkout_holds_status_expires_at_idx" ON "checkout_holds"("status", "expires_at");
CREATE INDEX "checkout_holds_package_type_start_date_status_expires_at_idx" ON "checkout_holds"("package_type", "start_date", "status", "expires_at");
CREATE INDEX "checkout_holds_package_id_start_date_end_date_idx" ON "checkout_holds"("package_id", "start_date", "end_date");

ALTER TABLE "booking_payment_requests"
  ADD COLUMN "checkout_hold_id" UUID,
  ADD COLUMN "rejection_code" "BookingPaymentRejectionCode";

INSERT INTO "checkout_holds" (
  "id", "reference", "status", "package_id", "package_type", "start_date",
  "end_date", "guest_count", "contact_email", "booking_snapshot",
  "total_amount", "payment_option", "downpayment_percentage",
  "required_initial_amount", "created_at", "expires_at", "converted_at",
  "idempotency_key", "idempotency_fingerprint"
)
SELECT
  gen_random_uuid(),
  'HOLD-' || upper(substr(md5(request."id"::text), 1, 16)),
  'CONVERTED'::"CheckoutHoldStatus",
  request."package_id",
  request."package_type",
  request."start_date",
  request."end_date",
  request."guest_count",
  lower(btrim(request."contact_email")),
  request."booking_snapshot",
  request."total_amount",
  request."payment_option",
  request."downpayment_percentage",
  request."required_initial_amount",
  request."submitted_at",
  request."submitted_at" + interval '10 minutes',
  request."submitted_at",
  gen_random_uuid(),
  request."idempotency_fingerprint"
FROM "booking_payment_requests" request;

UPDATE "booking_payment_requests" request
SET
  "checkout_hold_id" = hold."id",
  "rejection_code" = CASE
    WHEN request."status" = 'REQUIRES_RECONCILIATION' AND request."conflict" = 'PRICE_CHANGED' THEN 'PRICE_CHANGED'::"BookingPaymentRejectionCode"
    WHEN request."status" = 'REQUIRES_RECONCILIATION' AND request."conflict" = 'AMOUNT_MISMATCH' THEN 'AMOUNT_MISMATCH'::"BookingPaymentRejectionCode"
    WHEN request."status" = 'REQUIRES_RECONCILIATION' THEN 'INVENTORY_UNAVAILABLE'::"BookingPaymentRejectionCode"
    WHEN request."status" = 'REJECTED' THEN 'PAYMENT_PROOF_INVALID'::"BookingPaymentRejectionCode"
    ELSE NULL
  END
FROM "checkout_holds" hold
WHERE hold."reference" = 'HOLD-' || upper(substr(md5(request."id"::text), 1, 16));

ALTER TABLE "booking_payment_requests"
  ALTER COLUMN "checkout_hold_id" SET NOT NULL;

ALTER TABLE "booking_payment_requests"
  ADD CONSTRAINT "booking_payment_requests_checkout_hold_id_fkey"
    FOREIGN KEY ("checkout_hold_id") REFERENCES "checkout_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "booking_payment_requests_checkout_hold_id_key" ON "booking_payment_requests"("checkout_hold_id");

ALTER TABLE "reservation_unit_assignments"
  ADD COLUMN "checkout_hold_id" UUID;
ALTER TABLE "reservation_unit_assignments"
  DROP CONSTRAINT "reservation_unit_assignments_owner_check";
ALTER TABLE "reservation_unit_assignments"
  ADD CONSTRAINT "reservation_unit_assignments_owner_check" CHECK (
    (CASE WHEN "reservation_requirement_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "booking_payment_request_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "checkout_hold_id" IS NOT NULL THEN 1 ELSE 0 END) = 1
  );
CREATE UNIQUE INDEX "reservation_unit_assignments_checkout_hold_unit_key"
  ON "reservation_unit_assignments"("checkout_hold_id", "accommodation_unit_id");
ALTER TABLE "reservation_unit_assignments"
  ADD CONSTRAINT "reservation_unit_assignments_checkout_hold_id_fkey"
    FOREIGN KEY ("checkout_hold_id") REFERENCES "checkout_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_payment_requests"
  DROP CONSTRAINT "booking_payment_requests_package_id_fkey",
  DROP CONSTRAINT "booking_payment_requests_review_check",
  DROP CONSTRAINT "booking_payment_requests_amounts_check",
  DROP CONSTRAINT "booking_payment_requests_dates_check",
  DROP CONSTRAINT "booking_payment_requests_guest_count_check",
  DROP CONSTRAINT "booking_payment_requests_snapshot_check",
  DROP CONSTRAINT "booking_payment_requests_email_check";
DROP INDEX IF EXISTS "booking_payment_requests_contact_email_submitted_at_idx";

ALTER TABLE "booking_payment_requests"
  DROP COLUMN "package_id",
  DROP COLUMN "package_type",
  DROP COLUMN "start_date",
  DROP COLUMN "end_date",
  DROP COLUMN "guest_count",
  DROP COLUMN "contact_email",
  DROP COLUMN "booking_snapshot",
  DROP COLUMN "quoted_total_amount",
  DROP COLUMN "total_amount",
  DROP COLUMN "payment_option",
  DROP COLUMN "downpayment_percentage",
  DROP COLUMN "conflict";

UPDATE "booking_payment_requests"
SET
  "rejection_code" = COALESCE("rejection_code", 'PAYMENT_PROOF_INVALID'::"BookingPaymentRejectionCode"),
  "reviewed_at" = COALESCE("reviewed_at", "submitted_at"),
  "rejection_reason" = COALESCE("rejection_reason", 'Legacy payment request requires review under the checkout-hold workflow')
WHERE "status"::text = 'REQUIRES_RECONCILIATION';

UPDATE "booking_payment_requests"
SET
  "rejection_code" = COALESCE("rejection_code", 'PAYMENT_PROOF_INVALID'::"BookingPaymentRejectionCode"),
  "reviewed_at" = COALESCE("reviewed_at", "submitted_at"),
  "rejection_reason" = COALESCE("rejection_reason", 'Legacy payment proof was rejected')
WHERE "status"::text = 'REJECTED';

CREATE TYPE "BookingPaymentRequestStatus_new" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED');
ALTER TABLE "booking_payment_requests" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "booking_payment_requests"
  ALTER COLUMN "status" TYPE "BookingPaymentRequestStatus_new"
  USING CASE WHEN "status"::text = 'REQUIRES_RECONCILIATION' THEN 'REJECTED' ELSE "status"::text END::"BookingPaymentRequestStatus_new";
ALTER TYPE "BookingPaymentRequestStatus" RENAME TO "BookingPaymentRequestStatus_old";
ALTER TYPE "BookingPaymentRequestStatus_new" RENAME TO "BookingPaymentRequestStatus";
ALTER TABLE "booking_payment_requests" ALTER COLUMN "status" SET DEFAULT 'PENDING_REVIEW';
DROP TYPE "BookingPaymentRequestStatus_old";
DROP TYPE "BookingPaymentRequestConflict";

ALTER TABLE "booking_payment_requests"
  ADD CONSTRAINT "booking_payment_requests_amounts_check" CHECK ("amount" > 0 AND "required_initial_amount" > 0),
  ADD CONSTRAINT "booking_payment_requests_review_check" CHECK (
    ("status" = 'PENDING_REVIEW' AND "rejection_code" IS NULL AND "reviewed_at" IS NULL AND "reviewed_by_user_id" IS NULL AND "rejection_reason" IS NULL AND "reservation_id" IS NULL AND "payment_id" IS NULL)
    OR ("status" = 'APPROVED' AND "rejection_code" IS NULL AND "reviewed_at" IS NOT NULL AND "reviewed_by_user_id" IS NOT NULL AND "rejection_reason" IS NULL AND "reservation_id" IS NOT NULL AND "payment_id" IS NOT NULL)
    OR ("status" = 'REJECTED' AND "rejection_code" IS NOT NULL AND "reviewed_at" IS NOT NULL AND "rejection_reason" IS NOT NULL AND length(btrim("rejection_reason")) > 0 AND "reservation_id" IS NULL AND "payment_id" IS NULL)
  );

COMMIT;
