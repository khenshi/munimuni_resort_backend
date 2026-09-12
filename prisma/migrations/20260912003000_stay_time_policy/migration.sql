ALTER TABLE "resort_settings"
  ADD COLUMN "overnight_check_in_time" VARCHAR(5) NOT NULL DEFAULT '14:00',
  ADD COLUMN "overnight_check_out_time" VARCHAR(5) NOT NULL DEFAULT '12:00',
  ADD COLUMN "day_tour_check_in_time" VARCHAR(5) NOT NULL DEFAULT '08:00',
  ADD COLUMN "day_tour_check_out_time" VARCHAR(5) NOT NULL DEFAULT '17:00',
  ADD CONSTRAINT "resort_settings_stay_times_check" CHECK (
    "overnight_check_in_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
    "overnight_check_out_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
    "day_tour_check_in_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
    "day_tour_check_out_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
    "day_tour_check_in_time" < "day_tour_check_out_time"
  );

ALTER TABLE "reservations"
  ADD COLUMN "check_in_time" VARCHAR(5),
  ADD COLUMN "check_out_time" VARCHAR(5);

-- Historical rows had no saved operating times. Initialize policy only;
-- no actual attendance, financial snapshot, or scheduled date is changed.
UPDATE "reservations" SET
  "check_in_time" = CASE WHEN "package_type" = 'OVERNIGHT' THEN '14:00' ELSE '08:00' END,
  "check_out_time" = CASE WHEN "package_type" = 'OVERNIGHT' THEN '12:00' ELSE '17:00' END;

ALTER TABLE "reservations"
  ALTER COLUMN "check_in_time" SET NOT NULL,
  ALTER COLUMN "check_out_time" SET NOT NULL,
  ADD CONSTRAINT "reservations_stay_times_check" CHECK (
    "check_in_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
    "check_out_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
    ("package_type" <> 'DAY_TOUR' OR "check_in_time" < "check_out_time")
  );
