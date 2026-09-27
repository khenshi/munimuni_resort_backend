ALTER TABLE "payments" ADD COLUMN "equipment_rental_id" UUID;
ALTER TABLE "equipment_rental_payments" ADD COLUMN "ledger_payment_id" UUID;

-- Rental payments are independent transactions and therefore do not have a
-- reservation_id. Make the legacy reservation-only ledger nullable before
-- backfilling rental receipts below.
ALTER TABLE "payments"
  ALTER COLUMN "reservation_id" DROP NOT NULL;

ALTER TABLE "booking_payment_requests"
  DROP CONSTRAINT IF EXISTS "booking_payment_requests_payment_id_reservation_id_fkey";

DROP INDEX IF EXISTS "payments_id_reservation_id_key";
DROP INDEX IF EXISTS "booking_payment_requests_payment_id_reservation_id_key";

ALTER TABLE "booking_payment_requests"
  ADD CONSTRAINT "booking_payment_requests_payment_id_fkey"
  FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "payments_equipment_rental_id_received_at_idx"
  ON "payments"("equipment_rental_id", "received_at");

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_equipment_rental_id_fkey"
  FOREIGN KEY ("equipment_rental_id") REFERENCES "equipment_rentals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve legacy rental receipts in the canonical payment ledger. The legacy
-- rows remain for compatibility with existing rental responses and are linked
-- to their migrated ledger row below.
INSERT INTO "payments" (
  "id", "reference", "reservation_id", "equipment_rental_id", "amount",
  "purpose", "method", "external_reference", "received_at",
  "recorded_by_user_id", "voided_at", "voided_by_user_id", "void_reason",
  "idempotency_key", "idempotency_fingerprint", "created_at"
)
SELECT
  erp."id", erp."reference", NULL, erp."rental_id", erp."amount",
  'EQUIPMENT_RENTAL'::"PaymentPurpose", erp."method", erp."external_reference",
  erp."received_at", erp."recorded_by_user_id", erp."voided_at",
  erp."voided_by_user_id", erp."void_reason", NULL, NULL, erp."created_at"
FROM "equipment_rental_payments" erp
WHERE NOT EXISTS (
  SELECT 1 FROM "payments" p WHERE p."reference" = erp."reference"
);

UPDATE "equipment_rental_payments" erp
SET "ledger_payment_id" = p."id"
FROM "payments" p
WHERE p."reference" = erp."reference"
  AND p."equipment_rental_id" = erp."rental_id";

CREATE UNIQUE INDEX "equipment_rental_payments_ledger_payment_id_key"
  ON "equipment_rental_payments"("ledger_payment_id");
ALTER TABLE "equipment_rental_payments"
  ADD CONSTRAINT "equipment_rental_payments_ledger_payment_id_fkey"
  FOREIGN KEY ("ledger_payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
