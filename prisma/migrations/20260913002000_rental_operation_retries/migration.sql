-- AlterTable
ALTER TABLE "equipment_rentals" ADD COLUMN     "return_assessment" JSONB,
ADD COLUMN     "return_idempotency_fingerprint" VARCHAR(64),
ADD COLUMN     "return_idempotency_key" UUID;

-- AlterTable
ALTER TABLE "equipment_rental_payments" ADD COLUMN     "void_idempotency_fingerprint" VARCHAR(64),
ADD COLUMN     "void_idempotency_key" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rentals_return_idempotency_key_key" ON "equipment_rentals"("return_idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rental_payments_void_idempotency_key_key" ON "equipment_rental_payments"("void_idempotency_key");

-- Existing historical return/void metadata may be absent; never fabricate it.
ALTER TABLE "equipment_rentals" ADD CONSTRAINT "rental_return_request_check" CHECK (
 ("return_idempotency_key" IS NULL AND "return_idempotency_fingerprint" IS NULL AND "return_assessment" IS NULL) OR
 ("status" = 'RETURNED' AND "return_idempotency_key" IS NOT NULL AND "return_idempotency_fingerprint" IS NOT NULL AND
 "return_assessment" IS NOT NULL AND jsonb_typeof("return_assessment") = 'object'));
ALTER TABLE "equipment_rental_payments" ADD CONSTRAINT "rental_void_request_check" CHECK (
 ("void_idempotency_key" IS NULL AND "void_idempotency_fingerprint" IS NULL) OR
 ("voided_at" IS NOT NULL AND "void_idempotency_key" IS NOT NULL AND "void_idempotency_fingerprint" IS NOT NULL));
