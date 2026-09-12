-- CreateEnum
CREATE TYPE "BookingPaymentRequestStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'REQUIRES_RECONCILIATION');

-- CreateEnum
CREATE TYPE "BookingPaymentRequestConflict" AS ENUM ('PRICE_CHANGED', 'INVENTORY_UNAVAILABLE', 'AMOUNT_MISMATCH');

-- CreateTable
CREATE TABLE "booking_payment_requests" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(32) NOT NULL,
    "status" "BookingPaymentRequestStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "package_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "guest_count" INTEGER NOT NULL,
    "contact_email" VARCHAR(320) NOT NULL,
    "booking_snapshot" JSONB NOT NULL,
    "quoted_total_amount" DECIMAL(12,2) NOT NULL,
    "total_amount" DECIMAL(12,2) NOT NULL,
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
    "conflict" "BookingPaymentRequestConflict",
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(3),
    "reviewed_by_user_id" UUID,
    "rejection_reason" VARCHAR(500),
    "reservation_id" UUID,
    "idempotency_key" UUID NOT NULL,
    "idempotency_fingerprint" VARCHAR(64) NOT NULL,

    CONSTRAINT "booking_payment_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "booking_payment_requests_dates_check" CHECK ("end_date" >= "start_date"),
    CONSTRAINT "booking_payment_requests_guest_count_check" CHECK ("guest_count" BETWEEN 1 AND 1000),
    CONSTRAINT "booking_payment_requests_amounts_check" CHECK (
        "amount" > 0 AND "total_amount" > 0 AND "quoted_total_amount" > 0
        AND ("status" NOT IN ('PENDING_REVIEW', 'APPROVED')
             OR ("amount" = "total_amount" AND "quoted_total_amount" = "total_amount"))
    ),
    CONSTRAINT "booking_payment_requests_snapshot_check" CHECK (jsonb_typeof("booking_snapshot") = 'object'),
    CONSTRAINT "booking_payment_requests_reference_check" CHECK ("reference" ~ '^PAYREQ-[A-F0-9]{16}$'),
    CONSTRAINT "booking_payment_requests_email_check" CHECK ("contact_email" = lower(btrim("contact_email"))),
    CONSTRAINT "booking_payment_requests_fingerprint_check" CHECK ("idempotency_fingerprint" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "booking_payment_requests_proof_check" CHECK (
        "proof_width" > 0 AND "proof_height" > 0
        AND "proof_size_bytes" BETWEEN 1 AND 5242880
        AND (("proof_format" IN ('jpg', 'jpeg') AND "proof_mime_type" = 'image/jpeg')
          OR ("proof_format" = 'png' AND "proof_mime_type" = 'image/png')
          OR ("proof_format" = 'webp' AND "proof_mime_type" = 'image/webp'))
    ),
    CONSTRAINT "booking_payment_requests_review_check" CHECK (
        ("status" = 'PENDING_REVIEW' AND "conflict" IS NULL
         AND "reviewed_at" IS NULL AND "reviewed_by_user_id" IS NULL
         AND "rejection_reason" IS NULL AND "reservation_id" IS NULL)
        OR ("status" = 'REQUIRES_RECONCILIATION' AND "conflict" IS NOT NULL
         AND "reviewed_at" IS NULL AND "reviewed_by_user_id" IS NULL
         AND "rejection_reason" IS NULL AND "reservation_id" IS NULL)
        OR ("status" = 'APPROVED' AND "conflict" IS NULL
         AND "reviewed_at" IS NOT NULL AND "reviewed_by_user_id" IS NOT NULL
         AND "rejection_reason" IS NULL AND "reservation_id" IS NOT NULL)
        OR ("status" = 'REJECTED' AND "reviewed_at" IS NOT NULL
         AND "reviewed_by_user_id" IS NOT NULL AND "rejection_reason" IS NOT NULL
         AND length(btrim("rejection_reason")) > 0 AND "reservation_id" IS NULL)
    ),
    CONSTRAINT "booking_payment_requests_review_time_check" CHECK (
        "reviewed_at" IS NULL OR "reviewed_at" >= "submitted_at"
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "booking_payment_requests_reference_key" ON "booking_payment_requests"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "booking_payment_requests_proof_provider_asset_id_key" ON "booking_payment_requests"("proof_provider_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "booking_payment_requests_reservation_id_key" ON "booking_payment_requests"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "booking_payment_requests_idempotency_key_key" ON "booking_payment_requests"("idempotency_key");

-- CreateIndex
CREATE INDEX "booking_payment_requests_status_submitted_at_idx" ON "booking_payment_requests"("status", "submitted_at");

-- CreateIndex
CREATE INDEX "booking_payment_requests_contact_email_submitted_at_idx" ON "booking_payment_requests"("contact_email", "submitted_at");

-- CreateIndex
CREATE INDEX "booking_payment_requests_reviewed_by_user_id_reviewed_at_idx" ON "booking_payment_requests"("reviewed_by_user_id", "reviewed_at");

-- AddForeignKey
ALTER TABLE "booking_payment_requests" ADD CONSTRAINT "booking_payment_requests_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_payment_requests" ADD CONSTRAINT "booking_payment_requests_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_payment_requests" ADD CONSTRAINT "booking_payment_requests_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
