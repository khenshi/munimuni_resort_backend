ALTER TABLE "reservations"
  ADD COLUMN "extras_subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0;

CREATE TABLE "reservation_extras" (
  "id" UUID NOT NULL,
  "reservation_id" UUID NOT NULL,
  "booking_extra_id" UUID NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "pricing_mode" "BookingExtraPricingMode" NOT NULL,
  "unit_price" DECIMAL(12,2) NOT NULL,
  "quantity" INTEGER NOT NULL,
  "subtotal" DECIMAL(12,2) NOT NULL,
  "effect" "BookingExtraEffect" NOT NULL,
  "early_check_in_time" VARCHAR(5),
  "position" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reservation_extras_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reservation_extras_amount_check" CHECK ("unit_price" > 0 AND "quantity" > 0 AND "subtotal" = "unit_price" * "quantity"),
  CONSTRAINT "reservation_extras_effect_check" CHECK (("effect" = 'EARLY_CHECK_IN' AND "early_check_in_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') OR ("effect" = 'NONE' AND "early_check_in_time" IS NULL))
);

CREATE UNIQUE INDEX "reservation_extras_reservation_id_booking_extra_id_key" ON "reservation_extras"("reservation_id", "booking_extra_id");
CREATE UNIQUE INDEX "reservation_extras_reservation_id_position_key" ON "reservation_extras"("reservation_id", "position");
CREATE INDEX "reservation_extras_reservation_id_idx" ON "reservation_extras"("reservation_id");
ALTER TABLE "reservation_extras" ADD CONSTRAINT "reservation_extras_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "reservations" DROP CONSTRAINT "reservations_nonnegative_amounts";
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_pricing_totals" CHECK (
  "package_subtotal" >= 0 AND "entrance_subtotal" >= 0 AND "extras_subtotal" >= 0 AND
  "total_amount" = "package_subtotal" + "entrance_subtotal" + "extras_subtotal"
);
