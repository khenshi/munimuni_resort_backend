ALTER TABLE "booking_changes"
  ADD COLUMN "payment_option" "BookingPaymentOption",
  ADD COLUMN "payment_required_amount" DECIMAL(12,2),
  ADD COLUMN "payment_full_amount" DECIMAL(12,2),
  ADD COLUMN "payment_due_at" TIMESTAMPTZ(3),
  ADD COLUMN "cutoff_days" INTEGER,
  ADD COLUMN "cutoff_at" TIMESTAMPTZ(3),
  ADD COLUMN "approved_at" TIMESTAMPTZ(3),
  ADD COLUMN "approved_by_user_id" UUID;

ALTER TABLE "payment_submissions"
  ADD COLUMN "booking_change_id" UUID;

ALTER TABLE "reservation_unit_assignments"
  ADD COLUMN "booking_change_id" UUID;

ALTER TABLE "reservation_unit_assignments"
  DROP CONSTRAINT "reservation_unit_assignments_owner_check";

ALTER TABLE "reservation_unit_assignments"
  ADD CONSTRAINT "reservation_unit_assignments_owner_check" CHECK (
    (CASE WHEN "reservation_requirement_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "booking_payment_request_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "checkout_hold_id" IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN "booking_change_id" IS NOT NULL THEN 1 ELSE 0 END) = 1
  );

ALTER TABLE "booking_changes"
  DROP CONSTRAINT "booking_changes_values";

ALTER TABLE "booking_changes"
  ADD CONSTRAINT "booking_changes_values" CHECK (
    kind IN ('AMENDMENT','CANCELLATION','REVISION_HOLD')
    AND status IN ('PENDING','AWAITING_CONTACT','AWAITING_PAYMENT','APPROVED','REJECTED','WITHDRAWN','SUPERSEDED','EXPIRED')
    AND source IN ('GUEST','STAFF')
    AND (status <> 'AWAITING_CONTACT' OR kind = 'REVISION_HOLD')
    AND (payment_required_amount IS NULL OR payment_required_amount >= 0)
    AND (payment_full_amount IS NULL OR payment_full_amount >= 0)
    AND (cutoff_days IS NULL OR cutoff_days BETWEEN 0 AND 365)
  );

DROP INDEX "booking_changes_one_open";
CREATE UNIQUE INDEX "booking_changes_one_open"
  ON "booking_changes" ("reservation_id")
  WHERE "status" IN ('PENDING','AWAITING_CONTACT','AWAITING_PAYMENT');

CREATE UNIQUE INDEX "reservation_unit_assignments_booking_change_unit_key"
  ON "reservation_unit_assignments"("booking_change_id", "accommodation_unit_id");
CREATE INDEX "payment_submissions_booking_change_id_submitted_at_idx"
  ON "payment_submissions"("booking_change_id", "submitted_at");

ALTER TABLE "booking_changes"
  ADD CONSTRAINT "booking_change_approver"
  FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_submissions"
  ADD CONSTRAINT "payment_submissions_booking_change_id_fkey"
  FOREIGN KEY ("booking_change_id") REFERENCES "booking_changes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "reservation_unit_assignments"
  ADD CONSTRAINT "reservation_unit_assignments_booking_change_id_fkey"
  FOREIGN KEY ("booking_change_id") REFERENCES "booking_changes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
