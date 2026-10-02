ALTER TABLE "payment_submissions" DROP CONSTRAINT "payment_submissions_review_check";
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_review_check" CHECK (
  ("status" = 'PENDING' AND "reviewed_at" IS NULL AND "reviewed_by_user_id" IS NULL AND "rejection_reason" IS NULL AND "payment_id" IS NULL)
  OR ("status" = 'APPROVED' AND "reviewed_at" IS NOT NULL AND "reviewed_by_user_id" IS NOT NULL AND "rejection_reason" IS NULL AND "payment_id" IS NOT NULL)
  OR ("status" = 'REJECTED' AND "reviewed_at" IS NOT NULL AND "reviewed_by_user_id" IS NOT NULL AND "rejection_reason" IS NOT NULL AND "payment_id" IS NULL)
  OR ("status" = 'SUPERSEDED' AND "payment_id" IS NULL)
);
