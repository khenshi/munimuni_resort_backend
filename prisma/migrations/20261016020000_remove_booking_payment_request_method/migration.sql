BEGIN;

ALTER TABLE "booking_payment_requests"
DROP COLUMN "method";

COMMIT;
