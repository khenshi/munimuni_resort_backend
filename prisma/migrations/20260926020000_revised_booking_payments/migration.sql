CREATE TYPE "BookingPaymentOption" AS ENUM ('FULL', 'DOWNPAYMENT');
CREATE TYPE "PaymentPurpose" AS ENUM (
  'RESERVATION_INITIAL',
  'RESERVATION_BALANCE',
  'RESERVATION_ADDITIONAL',
  'EQUIPMENT_RENTAL'
);

ALTER TYPE "PaymentSubmissionStatus" ADD VALUE 'SUPERSEDED';

ALTER TABLE "resort_settings"
  ADD COLUMN "reservation_downpayment_percentage" INTEGER NOT NULL DEFAULT 50;

UPDATE "resort_settings"
SET "reservation_downpayment_percentage" = "reservation_deposit_percentage";

ALTER TABLE "resort_settings"
  ADD CONSTRAINT "resort_settings_downpayment_percentage_check"
  CHECK ("reservation_downpayment_percentage" BETWEEN 1 AND 99);

ALTER TABLE "reservations"
  ADD COLUMN "payment_option" "BookingPaymentOption" NOT NULL DEFAULT 'FULL';

UPDATE "reservations"
SET "payment_option" = CASE
  WHEN "deposit_percentage" = 100 THEN 'FULL'::"BookingPaymentOption"
  ELSE 'DOWNPAYMENT'::"BookingPaymentOption"
END;

ALTER TABLE "booking_payment_requests"
  ADD COLUMN "payment_option" "BookingPaymentOption" NOT NULL DEFAULT 'FULL',
  ADD COLUMN "downpayment_percentage" SMALLINT NOT NULL DEFAULT 50,
  ADD COLUMN "required_initial_amount" DECIMAL(12,2);

UPDATE "booking_payment_requests"
SET "required_initial_amount" = "amount";

ALTER TABLE "booking_payment_requests"
  ALTER COLUMN "required_initial_amount" SET NOT NULL,
  ADD CONSTRAINT "booking_payment_requests_downpayment_percentage_check"
    CHECK ("downpayment_percentage" BETWEEN 1 AND 99),
  ADD CONSTRAINT "booking_payment_requests_required_initial_amount_check"
    CHECK ("required_initial_amount" > 0);

ALTER TABLE "payments"
  ADD COLUMN "purpose" "PaymentPurpose" NOT NULL DEFAULT 'RESERVATION_INITIAL';

ALTER TABLE "payment_submissions"
  ADD COLUMN "purpose" "PaymentPurpose" NOT NULL DEFAULT 'RESERVATION_BALANCE';
