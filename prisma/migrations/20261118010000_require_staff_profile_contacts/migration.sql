-- Staff profiles require complete contact and emergency-contact details.
-- Do not invent personal contact data for existing records.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "staff_profiles"
    WHERE "email" IS NULL
       OR "phone" IS NULL
       OR "emergencyContactName" IS NULL
       OR "emergencyContactPhone" IS NULL
  ) THEN
    RAISE EXCEPTION
      'Cannot require staff profile contacts while null values exist; backfill real values or reset the development database first';
  END IF;
END
$$;

ALTER TABLE "staff_profiles"
  ALTER COLUMN "email" SET NOT NULL,
  ALTER COLUMN "phone" SET NOT NULL,
  ALTER COLUMN "emergencyContactName" SET NOT NULL,
  ALTER COLUMN "emergencyContactPhone" SET NOT NULL;
