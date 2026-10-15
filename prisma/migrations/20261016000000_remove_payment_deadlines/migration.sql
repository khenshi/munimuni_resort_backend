BEGIN;

ALTER TABLE "reservations"
DROP CONSTRAINT "reservations_payment_deadline_check";

DROP INDEX "reservations_status_payment_deadline_idx";

ALTER TABLE "reservations"
DROP COLUMN "payment_deadline";

ALTER TABLE "resort_settings"
DROP CONSTRAINT "resort_settings_payment_window";

ALTER TABLE "resort_settings"
DROP COLUMN "reservation_payment_window_hours";

COMMIT;
