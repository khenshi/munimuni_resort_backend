CREATE TABLE "reservation_additional_charges" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "booking_extra_id" UUID,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(1000),
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "recorded_by_user_id" UUID NOT NULL,
    "idempotency_key" UUID,
    "idempotency_fingerprint" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reservation_additional_charges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reservation_additional_charges_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "reservation_additional_charges_amount_check" CHECK ("unit_price" > 0 AND "subtotal" > 0 AND "subtotal" = "unit_price" * "quantity")
);

ALTER TABLE "payments" ADD COLUMN "additional_charge_id" UUID;

CREATE INDEX "reservation_additional_charges_reservation_id_created_at_idx"
  ON "reservation_additional_charges"("reservation_id", "created_at");
CREATE INDEX "reservation_additional_charges_booking_extra_id_idx"
  ON "reservation_additional_charges"("booking_extra_id");
CREATE UNIQUE INDEX "reservation_additional_charges_idempotency_key_key"
  ON "reservation_additional_charges"("idempotency_key");
CREATE INDEX "payments_additional_charge_id_received_at_idx"
  ON "payments"("additional_charge_id", "received_at");

ALTER TABLE "reservation_additional_charges"
  ADD CONSTRAINT "reservation_additional_charges_reservation_id_fkey"
  FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reservation_additional_charges"
  ADD CONSTRAINT "reservation_additional_charges_booking_extra_id_fkey"
  FOREIGN KEY ("booking_extra_id") REFERENCES "booking_extras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reservation_additional_charges"
  ADD CONSTRAINT "reservation_additional_charges_recorded_by_user_id_fkey"
  FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_additional_charge_id_fkey"
  FOREIGN KEY ("additional_charge_id") REFERENCES "reservation_additional_charges"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
