BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE "reservations" IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "reservations"
    WHERE "status" IN ('PENDING', 'REJECTED')
  ) THEN
    RAISE EXCEPTION
      'Reservation status cleanup requires a disposable database reset: pending or rejected rows still exist';
  END IF;
END;
$$;

ALTER TABLE "reservations"
  DROP CONSTRAINT "completed_sales_values",
  DROP CONSTRAINT "reservations_lifecycle_state_check",
  DROP CONSTRAINT "reservations_lifecycle_timestamps_check";

ALTER TABLE "reservations"
  ALTER COLUMN "status" DROP DEFAULT;

CREATE TYPE "ReservationStatus_new" AS ENUM (
  'CONFIRMED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED'
);

ALTER TABLE "reservations"
  ALTER COLUMN "status" TYPE "ReservationStatus_new"
  USING ("status"::text::"ReservationStatus_new");

ALTER TYPE "ReservationStatus" RENAME TO "ReservationStatus_old";
ALTER TYPE "ReservationStatus_new" RENAME TO "ReservationStatus";

ALTER TABLE "reservations"
  ALTER COLUMN "status" SET DEFAULT 'CONFIRMED';

DROP TYPE "ReservationStatus_old";

ALTER TABLE "reservations"
  ADD CONSTRAINT "completed_sales_values" CHECK (
    ("completed_booking_sales" IS NULL AND "completed_rental_sales" IS NULL) OR
    ("status" = 'CHECKED_OUT' AND "checked_out_at" IS NOT NULL AND
     "completed_booking_sales" >= 0 AND "completed_rental_sales" >= 0 AND
     "completed_booking_sales" IS NOT NULL AND "completed_rental_sales" IS NOT NULL)
  ),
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
  ),
  ADD CONSTRAINT "reservations_lifecycle_timestamps_check" CHECK (
    "status" <> 'CONFIRMED' OR "confirmed_at" IS NOT NULL
  );
COMMIT;
