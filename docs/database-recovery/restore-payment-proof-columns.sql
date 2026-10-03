BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE "booking_payment_requests", "payment_submissions", "payment_evidence" IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE "booking_payment_requests"
  ADD COLUMN "proof_provider_asset_id" VARCHAR(255),
  ADD COLUMN "proof_public_id" VARCHAR(500),
  ADD COLUMN "proof_format" VARCHAR(32),
  ADD COLUMN "proof_mime_type" VARCHAR(64),
  ADD COLUMN "proof_width" INTEGER,
  ADD COLUMN "proof_height" INTEGER,
  ADD COLUMN "proof_size_bytes" INTEGER;
UPDATE "booking_payment_requests" r SET
  "proof_provider_asset_id" = e."provider_asset_id",
  "proof_public_id" = e."public_id",
  "proof_format" = e."format",
  "proof_mime_type" = e."mime_type",
  "proof_width" = e."width",
  "proof_height" = e."height",
  "proof_size_bytes" = e."size_bytes"
FROM "payment_evidence" e WHERE e."booking_payment_request_id" = r."id";
ALTER TABLE "booking_payment_requests"
  ALTER COLUMN "proof_provider_asset_id" SET NOT NULL,
  ALTER COLUMN "proof_public_id" SET NOT NULL,
  ALTER COLUMN "proof_format" SET NOT NULL,
  ALTER COLUMN "proof_mime_type" SET NOT NULL,
  ALTER COLUMN "proof_width" SET NOT NULL,
  ALTER COLUMN "proof_height" SET NOT NULL,
  ALTER COLUMN "proof_size_bytes" SET NOT NULL;
CREATE UNIQUE INDEX "booking_payment_requests_proof_provider_asset_id_key" ON "booking_payment_requests"("proof_provider_asset_id");
ALTER TABLE "payment_submissions"
  ADD COLUMN "proof_provider_asset_id" VARCHAR(255),
  ADD COLUMN "proof_public_id" VARCHAR(500),
  ADD COLUMN "proof_format" VARCHAR(32),
  ADD COLUMN "proof_mime_type" VARCHAR(64),
  ADD COLUMN "proof_width" INTEGER,
  ADD COLUMN "proof_height" INTEGER,
  ADD COLUMN "proof_size_bytes" INTEGER;
UPDATE "payment_submissions" r SET
  "proof_provider_asset_id" = e."provider_asset_id",
  "proof_public_id" = e."public_id",
  "proof_format" = e."format",
  "proof_mime_type" = e."mime_type",
  "proof_width" = e."width",
  "proof_height" = e."height",
  "proof_size_bytes" = e."size_bytes"
FROM "payment_evidence" e WHERE e."payment_submission_id" = r."id";
ALTER TABLE "payment_submissions"
  ALTER COLUMN "proof_provider_asset_id" SET NOT NULL,
  ALTER COLUMN "proof_public_id" SET NOT NULL,
  ALTER COLUMN "proof_format" SET NOT NULL,
  ALTER COLUMN "proof_mime_type" SET NOT NULL,
  ALTER COLUMN "proof_width" SET NOT NULL,
  ALTER COLUMN "proof_height" SET NOT NULL,
  ALTER COLUMN "proof_size_bytes" SET NOT NULL;
CREATE UNIQUE INDEX "payment_submissions_proof_provider_asset_id_key" ON "payment_submissions"("proof_provider_asset_id");
ALTER TABLE "booking_payment_requests" ADD CONSTRAINT "booking_payment_requests_proof_check"
  CHECK ("proof_width" > 0 AND "proof_height" > 0 AND "proof_size_bytes" BETWEEN 1 AND 5242880
    AND (("proof_format" IN ('jpg', 'jpeg') AND "proof_mime_type" = 'image/jpeg')
      OR ("proof_format" = 'png' AND "proof_mime_type" = 'image/png')
      OR ("proof_format" = 'webp' AND "proof_mime_type" = 'image/webp')));
ALTER TABLE "payment_submissions" ADD CONSTRAINT "payment_submissions_proof_dimensions_check"
  CHECK ("proof_width" > 0 AND "proof_height" > 0 AND "proof_size_bytes" > 0);
CREATE FUNCTION sync_booking_payment_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE request_row "booking_payment_requests"%ROWTYPE;
BEGIN
  SELECT * INTO request_row FROM "booking_payment_requests" WHERE "id" = NEW."id";
  INSERT INTO "payment_evidence" (
    "id", "payment_id", "booking_payment_request_id", "provider_asset_id", "public_id",
    "format", "mime_type", "width", "height", "size_bytes", "created_at"
  ) VALUES (
    gen_random_uuid(), request_row."payment_id", request_row."id", request_row."proof_provider_asset_id", request_row."proof_public_id",
    request_row."proof_format", request_row."proof_mime_type", request_row."proof_width", request_row."proof_height", request_row."proof_size_bytes", request_row."submitted_at"
  ) ON CONFLICT ("booking_payment_request_id") DO UPDATE SET "payment_id" = EXCLUDED."payment_id";
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER booking_payment_evidence_compatibility
AFTER INSERT OR UPDATE ON "booking_payment_requests"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sync_booking_payment_evidence();
CREATE FUNCTION sync_payment_submission_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE request_row "payment_submissions"%ROWTYPE;
BEGIN
  SELECT * INTO request_row FROM "payment_submissions" WHERE "id" = NEW."id";
  INSERT INTO "payment_evidence" (
    "id", "payment_id", "payment_submission_id", "provider_asset_id", "public_id",
    "format", "mime_type", "width", "height", "size_bytes", "created_at"
  ) VALUES (
    gen_random_uuid(), request_row."payment_id", request_row."id", request_row."proof_provider_asset_id", request_row."proof_public_id",
    request_row."proof_format", request_row."proof_mime_type", request_row."proof_width", request_row."proof_height", request_row."proof_size_bytes", request_row."submitted_at"
  ) ON CONFLICT ("payment_submission_id") DO UPDATE SET "payment_id" = EXCLUDED."payment_id";
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER payment_submission_evidence_compatibility
AFTER INSERT OR UPDATE ON "payment_submissions"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION sync_payment_submission_evidence();
COMMIT;
