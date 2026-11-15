-- Normalize booking-extra applicability into a relational join table.
CREATE TABLE "booking_extra_package_types" (
  "booking_extra_id" UUID NOT NULL,
  "package_type" "PackageType" NOT NULL,
  CONSTRAINT "booking_extra_package_types_pkey"
    PRIMARY KEY ("booking_extra_id", "package_type"),
  CONSTRAINT "booking_extra_package_types_booking_extra_id_fkey"
    FOREIGN KEY ("booking_extra_id") REFERENCES "booking_extras"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

INSERT INTO "booking_extra_package_types" ("booking_extra_id", "package_type")
SELECT "id", "package_type"
FROM "booking_extras", unnest("applicable_package_types") AS "package_type"
ON CONFLICT DO NOTHING;

CREATE INDEX "booking_extra_package_types_package_type_idx"
  ON "booking_extra_package_types"("package_type");

ALTER TABLE "booking_extras" DROP COLUMN "applicable_package_types";

-- One canonical payment row now serves reservation and equipment-rental money.
ALTER TABLE "payments"
  ADD COLUMN "void_idempotency_key" UUID,
  ADD COLUMN "void_idempotency_fingerprint" VARCHAR(64);

CREATE UNIQUE INDEX "payments_void_idempotency_key_key"
  ON "payments"("void_idempotency_key");

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_void_idempotency_metadata_complete" CHECK (
    ("void_idempotency_key" IS NULL AND "void_idempotency_fingerprint" IS NULL)
    OR
    ("void_idempotency_key" IS NOT NULL AND "void_idempotency_fingerprint" IS NOT NULL)
  ),
  ADD CONSTRAINT "payments_owner_check" CHECK (
    (
      "purpose" IN ('RESERVATION_INITIAL', 'RESERVATION_BALANCE', 'RESERVATION_ADDITIONAL')
      AND "reservation_id" IS NOT NULL
      AND "equipment_rental_id" IS NULL
    )
    OR
    (
      "purpose" = 'EQUIPMENT_RENTAL'
      AND "reservation_id" IS NULL
      AND "equipment_rental_id" IS NOT NULL
    )
  ),
  ADD CONSTRAINT "payments_additional_charge_purpose_check" CHECK (
    ("purpose" = 'RESERVATION_ADDITIONAL' AND "additional_charge_id" IS NOT NULL)
    OR
    ("purpose" <> 'RESERVATION_ADDITIONAL' AND "additional_charge_id" IS NULL)
  );

CREATE UNIQUE INDEX "reservation_additional_charges_id_reservation_id_key"
  ON "reservation_additional_charges"("id", "reservation_id");

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_additional_charge_reservation_fkey"
  FOREIGN KEY ("additional_charge_id", "reservation_id")
  REFERENCES "reservation_additional_charges"("id", "reservation_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

DROP TABLE "equipment_rental_payments";

-- Correct package guest-count semantics: zero is valid and nullable max guests
-- must not make an included-guest value invalid by accident.
ALTER TABLE "packages" DROP CONSTRAINT IF EXISTS "packages_included_guests_valid";
ALTER TABLE "packages"
  ADD CONSTRAINT "packages_guest_counts_check" CHECK (
    ("included_guests" IS NULL OR "included_guests" >= 0)
    AND ("max_guests" IS NULL OR "max_guests" > 0)
    AND (
      "included_guests" IS NULL
      OR "max_guests" IS NULL
      OR "included_guests" <= "max_guests"
    )
  );

-- Preserve lifecycle metadata integrity for date blocks.
ALTER TABLE "booking_date_blocks"
  ADD CONSTRAINT "booking_date_blocks_lifecycle_check" CHECK (
    ("status" = 'ACTIVE' AND "deactivated_by_user_id" IS NULL AND "deactivated_at" IS NULL)
    OR
    ("status" = 'INACTIVE' AND "deactivated_by_user_id" IS NOT NULL AND "deactivated_at" IS NOT NULL)
  );

-- Restore business/history foreign keys that were accidentally removed by the
-- package-pricing migration.
ALTER TABLE "reservation_extras"
  ADD CONSTRAINT "reservation_extras_booking_extra_id_fkey"
  FOREIGN KEY ("booking_extra_id") REFERENCES "booking_extras"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_financial_adjustments"
  ADD CONSTRAINT "booking_financial_adjustments_change_id_fkey"
  FOREIGN KEY ("change_id") REFERENCES "booking_changes"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_changes"
  ADD CONSTRAINT "booking_changes_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_revisions"
  ADD CONSTRAINT "booking_revisions_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notification_email_deliveries"
  ADD CONSTRAINT "notification_email_deliveries_reviewer_user_id_fkey"
  FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
