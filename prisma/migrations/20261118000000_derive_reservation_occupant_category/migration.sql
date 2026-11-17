-- Category is derived from a guest's birth date and the reservation start date.
-- Do not invent dates for existing occupants; operators must reset development
-- fixtures or backfill real dates before applying this contract change.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "reservation_occupants"
    WHERE "date_of_birth" IS NULL
  ) THEN
    RAISE EXCEPTION
      'Cannot make reservation_occupants.date_of_birth required while null rows exist; backfill real dates or reset the development database first';
  END IF;
END
$$;

ALTER TABLE "reservation_occupants"
  ALTER COLUMN "date_of_birth" SET NOT NULL,
  DROP COLUMN "category";

DROP TYPE "ReservationOccupantCategory";
