ALTER TABLE "resort_settings"
  ADD COLUMN "booking_change_cutoff_days" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "booking_cancellation_cutoff_days" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "resort_settings"
  ADD CONSTRAINT "resort_settings_booking_cutoff_days_check"
  CHECK (
    "booking_change_cutoff_days" BETWEEN 0 AND 365
    AND "booking_cancellation_cutoff_days" BETWEEN 0 AND 365
  );
