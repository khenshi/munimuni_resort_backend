ALTER TABLE "reservations"
  ADD COLUMN "checked_in_at" TIMESTAMPTZ(3),
  ADD COLUMN "checked_out_at" TIMESTAMPTZ(3),
  ADD COLUMN "checked_in_by_user_id" UUID,
  ADD COLUMN "checked_out_by_user_id" UUID,
  ADD CONSTRAINT "reservations_checked_in_by_user_id_fkey" FOREIGN KEY ("checked_in_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "reservations_checked_out_by_user_id_fkey" FOREIGN KEY ("checked_out_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "reservations_lifecycle_state_check" CHECK (
    ("status" NOT IN ('CHECKED_IN', 'CHECKED_OUT') AND
     "checked_in_at" IS NULL AND "checked_out_at" IS NULL AND
     "checked_in_by_user_id" IS NULL AND "checked_out_by_user_id" IS NULL)
    OR ("status" = 'CHECKED_IN' AND "checked_in_at" IS NOT NULL AND
        "checked_in_by_user_id" IS NOT NULL AND "checked_out_at" IS NULL AND
        "checked_out_by_user_id" IS NULL AND "checked_in_at" >= "created_at")
    OR ("status" = 'CHECKED_OUT' AND "checked_in_at" IS NOT NULL AND
        "checked_in_by_user_id" IS NOT NULL AND "checked_out_at" IS NOT NULL AND
        "checked_out_by_user_id" IS NOT NULL AND "checked_in_at" >= "created_at" AND
        "checked_out_at" >= "checked_in_at")
  );

ALTER TABLE "reservations" DROP CONSTRAINT "reservations_payment_deadline_check";
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_payment_deadline_check" CHECK (
  ("payment_deadline" IS NOT NULL AND "payment_deadline" > "created_at")
  OR ("payment_deadline" IS NULL AND "status" IN ('CONFIRMED', 'CANCELLED', 'CHECKED_IN', 'CHECKED_OUT')
      AND "deposit_percentage" = 100 AND "required_deposit_amount" = "total_amount")
);

CREATE TABLE "reservation_unit_occupancies" (
  "accommodation_unit_id" UUID NOT NULL,
  "reservation_id" UUID NOT NULL,
  "occupied_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "reservation_unit_occupancies_pkey" PRIMARY KEY ("accommodation_unit_id"),
  CONSTRAINT "reservation_unit_occupancies_accommodation_unit_id_fkey" FOREIGN KEY ("accommodation_unit_id") REFERENCES "accommodation_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "reservation_unit_occupancies_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "reservation_unit_occupancies_reservation_id_idx" ON "reservation_unit_occupancies"("reservation_id");

INSERT INTO "permissions" ("id", "key", "description", "created_at") VALUES
  (gen_random_uuid(), 'reservations:check-in', 'Record guest arrival for a confirmed reservation', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'reservations:check-out', 'Record departure for an active reservation', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT role."id", permission."id", CURRENT_TIMESTAMP
FROM "roles" AS role CROSS JOIN "permissions" AS permission
WHERE role."key" IN ('SUPERADMIN', 'ADMIN', 'MANAGER', 'FRONT_DESK')
AND permission."key" IN ('reservations:check-in', 'reservations:check-out')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
