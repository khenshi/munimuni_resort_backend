ALTER TABLE "packages"
ADD COLUMN "weekday_price_per_guest" DECIMAL(12,2),
ADD COLUMN "weekend_price_per_guest" DECIMAL(12,2),
ALTER COLUMN "base_price" DROP NOT NULL,
ALTER COLUMN "max_guests" DROP NOT NULL;

-- Preserve existing Basic Day Tour prices as both weekday and weekend prices.
UPDATE "packages"
SET
  "weekday_price_per_guest" = "base_price",
  "weekend_price_per_guest" = "base_price",
  "base_price" = NULL,
  "max_guests" = NULL
WHERE "type" = 'DAY_TOUR' AND "pricing_mode" = 'PER_PERSON';

-- Overnight entrance is included for every guest, so it has no limited
-- included-entrance count.
UPDATE "packages"
SET "included_guests" = NULL
WHERE "type" = 'OVERNIGHT';
