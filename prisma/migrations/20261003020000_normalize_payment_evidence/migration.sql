BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE "booking_payment_requests", "payment_submissions", "payment_evidence" IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "booking_payment_requests" r
    LEFT JOIN "payment_evidence" e ON e."booking_payment_request_id" = r."id"
    WHERE e."id" IS NULL
      OR ROW(e."provider_asset_id", e."public_id", e."format", e."mime_type", e."width", e."height", e."size_bytes", e."payment_id")
         IS DISTINCT FROM ROW(r."proof_provider_asset_id", r."proof_public_id", r."proof_format", r."proof_mime_type", r."proof_width", r."proof_height", r."proof_size_bytes", r."payment_id")
  ) THEN
    RAISE EXCEPTION 'Booking request evidence is missing or inconsistent';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "payment_submissions" s
    JOIN "payment_evidence" e ON e."provider_asset_id" = s."proof_provider_asset_id"
  ) THEN
    RAISE EXCEPTION 'Payment submission provider identifier conflicts with existing evidence';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "payment_submissions" s
    JOIN "payment_evidence" e ON e."payment_id" = s."payment_id"
  ) THEN
    RAISE EXCEPTION 'Payment submission payment already owns evidence';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "payment_submissions" s LEFT JOIN "payments" p ON p."id" = s."payment_id"
    WHERE (s."status" = 'APPROVED' AND s."payment_id" IS NULL)
      OR (s."payment_id" IS NOT NULL AND (s."status" <> 'APPROVED' OR p."reservation_id" IS DISTINCT FROM s."reservation_id"))
  ) OR EXISTS (
    SELECT 1 FROM "booking_payment_requests" r LEFT JOIN "payments" p ON p."id" = r."payment_id"
    WHERE (r."status" = 'APPROVED' AND (r."payment_id" IS NULL OR r."reservation_id" IS NULL))
      OR (r."payment_id" IS NOT NULL AND (r."status" <> 'APPROVED' OR p."reservation_id" IS DISTINCT FROM r."reservation_id"))
  ) THEN
    RAISE EXCEPTION 'Approved proof payment links are inconsistent';
  END IF;
END;
$$;

ALTER TABLE "payment_evidence" ADD COLUMN "payment_submission_id" UUID;
CREATE UNIQUE INDEX "payment_evidence_payment_submission_id_key" ON "payment_evidence"("payment_submission_id");
ALTER TABLE "payment_evidence" ADD CONSTRAINT "payment_evidence_payment_submission_id_fkey"
  FOREIGN KEY ("payment_submission_id") REFERENCES "payment_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_evidence" DROP CONSTRAINT "payment_evidence_owner_check";
ALTER TABLE "payment_evidence" ADD CONSTRAINT "payment_evidence_owner_check"
  CHECK ("payment_id" IS NOT NULL OR "booking_payment_request_id" IS NOT NULL OR "payment_submission_id" IS NOT NULL);
ALTER TABLE "payment_evidence" ADD CONSTRAINT "payment_evidence_request_owner_check"
  CHECK ("booking_payment_request_id" IS NULL OR "payment_submission_id" IS NULL);

ALTER TABLE "payment_evidence" ADD CONSTRAINT "payment_evidence_metadata_check"
  CHECK ("width" > 0 AND "height" > 0 AND "size_bytes" BETWEEN 1 AND 5242880
    AND (("format" IN ('jpg', 'jpeg') AND "mime_type" = 'image/jpeg')
      OR ("format" = 'png' AND "mime_type" = 'image/png')
      OR ("format" = 'webp' AND "mime_type" = 'image/webp')));

INSERT INTO "payment_evidence" (
  "id", "payment_id", "payment_submission_id", "provider_asset_id", "public_id",
  "format", "mime_type", "width", "height", "size_bytes", "created_at"
)
SELECT gen_random_uuid(), "payment_id", "id", "proof_provider_asset_id", "proof_public_id",
  "proof_format", "proof_mime_type", "proof_width", "proof_height", "proof_size_bytes", "submitted_at"
FROM "payment_submissions";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "payment_submissions" s LEFT JOIN "payment_evidence" e ON e."payment_submission_id" = s."id"
    WHERE e."id" IS NULL
      OR ROW(e."provider_asset_id", e."public_id", e."format", e."mime_type", e."width", e."height", e."size_bytes", e."created_at", e."payment_id")
         IS DISTINCT FROM ROW(s."proof_provider_asset_id", s."proof_public_id", s."proof_format", s."proof_mime_type", s."proof_width", s."proof_height", s."proof_size_bytes", s."submitted_at", s."payment_id")
  ) THEN
    RAISE EXCEPTION 'Payment submission evidence backfill failed verification';
  END IF;
END;
$$;

DROP TRIGGER "booking_payment_evidence_compatibility" ON "booking_payment_requests";
DROP FUNCTION sync_booking_payment_evidence();
ALTER TABLE "booking_payment_requests"
  DROP COLUMN "proof_provider_asset_id", DROP COLUMN "proof_public_id", DROP COLUMN "proof_format",
  DROP COLUMN "proof_mime_type", DROP COLUMN "proof_width", DROP COLUMN "proof_height", DROP COLUMN "proof_size_bytes";
ALTER TABLE "payment_submissions"
  DROP COLUMN "proof_provider_asset_id", DROP COLUMN "proof_public_id", DROP COLUMN "proof_format",
  DROP COLUMN "proof_mime_type", DROP COLUMN "proof_width", DROP COLUMN "proof_height", DROP COLUMN "proof_size_bytes";
COMMIT;
