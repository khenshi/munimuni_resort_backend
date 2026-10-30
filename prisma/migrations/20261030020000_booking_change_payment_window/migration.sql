ALTER TABLE "resort_settings"
  ADD COLUMN "booking_change_payment_window_minutes" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "resort_settings"
  ADD CONSTRAINT "resort_settings_booking_change_payment_window_minutes_check"
  CHECK ("booking_change_payment_window_minutes" BETWEEN 1 AND 1440);
