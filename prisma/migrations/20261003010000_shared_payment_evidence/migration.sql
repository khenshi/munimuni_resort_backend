BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE "booking_payment_requests" IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE "payment_evidence" ALTER COLUMN "payment_id" DROP NOT NULL;
ALTER TABLE "payment_evidence" ADD COLUMN "booking_payment_request_id" UUID;
CREATE UNIQUE INDEX "payment_evidence_booking_payment_request_id_key" ON "payment_evidence"("booking_payment_request_id");
ALTER TABLE "payment_evidence" ADD CONSTRAINT "payment_evidence_booking_payment_request_id_fkey"
  FOREIGN KEY ("booking_payment_request_id") REFERENCES "booking_payment_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_evidence" ADD CONSTRAINT "payment_evidence_owner_check"
  CHECK ("payment_id" IS NOT NULL OR "booking_payment_request_id" IS NOT NULL);
INSERT INTO "payment_evidence" (
  "id", "payment_id", "booking_payment_request_id", "provider_asset_id", "public_id",
  "format", "mime_type", "width", "height", "size_bytes", "created_at"
)
SELECT gen_random_uuid(), "payment_id", "id", "proof_provider_asset_id", "proof_public_id",
  "proof_format", "proof_mime_type", "proof_width", "proof_height", "proof_size_bytes", "submitted_at"
FROM "booking_payment_requests";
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
COMMIT;
