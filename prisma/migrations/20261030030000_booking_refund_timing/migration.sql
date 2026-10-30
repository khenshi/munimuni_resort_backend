CREATE TYPE "BookingRefundTiming" AS ENUM ('NOW', 'CHECK_IN_DAY');

ALTER TABLE "booking_change_previews"
  ADD COLUMN "refund_timing" "BookingRefundTiming";

ALTER TABLE "booking_changes"
  ADD COLUMN "refund_timing" "BookingRefundTiming";

ALTER TABLE "booking_settlements"
  ADD COLUMN "refund_timing" "BookingRefundTiming",
  ADD COLUMN "refund_due_at" TIMESTAMPTZ(3);
