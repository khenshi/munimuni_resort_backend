-- Voucher codes may be reusable, with NULL meaning unlimited redemptions.
ALTER TABLE "vouchers"
  ADD COLUMN "max_redemptions" INTEGER;

-- Existing vouchers retain their previous single-use behavior when this
-- migration is applied without the requested development reset.
UPDATE "vouchers"
SET "max_redemptions" = 1
WHERE "max_redemptions" IS NULL;

ALTER TABLE "vouchers"
  ADD CONSTRAINT "vouchers_max_redemptions_valid"
  CHECK ("max_redemptions" IS NULL OR "max_redemptions" > 0);

DROP INDEX "voucher_redemptions_one_claim_per_code";
