-- Recovery for databases where 20260926040000_centralize_rental_payments
-- committed its DDL but failed while backfilling legacy rental payments.
--
-- Run this only after confirming that the migration's partial DDL is present.
-- This script does not drop tables, columns, indexes, or data.

BEGIN;

ALTER TABLE "payments"
  ALTER COLUMN "reservation_id" DROP NOT NULL;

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

CREATE UNIQUE INDEX IF NOT EXISTS
  "equipment_rental_payments_ledger_payment_id_key"
  ON "equipment_rental_payments"("ledger_payment_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'equipment_rental_payments_ledger_payment_id_fkey'
  ) THEN
    ALTER TABLE "equipment_rental_payments"
      ADD CONSTRAINT "equipment_rental_payments_ledger_payment_id_fkey"
      FOREIGN KEY ("ledger_payment_id") REFERENCES "payments"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "equipment_rental_payments"
    WHERE "ledger_payment_id" IS NULL
  ) THEN
    RAISE EXCEPTION
      'Rental payment recovery incomplete: one or more legacy rows are still unlinked';
  END IF;
END
$$;

COMMIT;
