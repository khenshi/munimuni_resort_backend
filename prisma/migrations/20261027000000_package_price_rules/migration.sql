BEGIN;
LOCK TABLE "packages" IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "packages") THEN
    RAISE EXCEPTION 'Package price rules migration requires an empty packages table; existing package data requires a separately reviewed backfill';
  END IF;
END $$;

CREATE TYPE "PackagePriceUnit" AS ENUM ('PER_PACKAGE', 'PER_NIGHT', 'PER_GUEST');
CREATE TYPE "PackagePriceRuleKind" AS ENUM ('DATE_RANGE', 'WEEKDAY');
CREATE TYPE "PackagePriceRuleStatus" AS ENUM ('ACTIVE', 'INACTIVE');

CREATE TABLE "package_price_rules" (
  "id" UUID NOT NULL,
  "package_id" UUID NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "unit" "PackagePriceUnit" NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "kind" "PackagePriceRuleKind" NOT NULL,
  "start_date" DATE,
  "end_date" DATE,
  "day_of_week" SMALLINT,
  "status" "PackagePriceRuleStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "package_price_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "package_price_rules_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "package_price_rules_amount_positive" CHECK ("amount" > 0),
  CONSTRAINT "package_price_rules_day_of_week_valid" CHECK ("day_of_week" IS NULL OR "day_of_week" BETWEEN 0 AND 6),
  CONSTRAINT "package_price_rules_shape_valid" CHECK (
    ("kind" = 'DATE_RANGE' AND "start_date" IS NOT NULL AND "end_date" IS NOT NULL AND "day_of_week" IS NULL AND "start_date" < "end_date") OR
    ("kind" = 'WEEKDAY' AND "day_of_week" IS NOT NULL AND ("start_date" IS NULL OR "end_date" IS NULL OR "start_date" < "end_date"))
  )
);

CREATE INDEX "package_price_rules_lookup_idx" ON "package_price_rules" ("package_id", "status", "kind", "unit", "start_date", "end_date", "day_of_week");
ALTER TABLE "package_price_rules" ADD CONSTRAINT "package_price_rules_date_range_excl" EXCLUDE USING gist (
  "package_id" WITH =, "unit" WITH =, daterange("start_date", "end_date", '[)') WITH &&
) WHERE ("status" = 'ACTIVE' AND "kind" = 'DATE_RANGE');
ALTER TABLE "package_price_rules" ADD CONSTRAINT "package_price_rules_weekday_excl" EXCLUDE USING gist (
  "package_id" WITH =, "unit" WITH =, "day_of_week" WITH =, daterange("start_date", "end_date", '[)') WITH &&
) WHERE ("status" = 'ACTIVE' AND "kind" = 'WEEKDAY');

ALTER TABLE "reservations" ADD COLUMN "pricing_breakdown" JSONB;
ALTER TABLE "packages" DROP COLUMN "weekday_price_per_guest", DROP COLUMN "weekend_price_per_guest", ALTER COLUMN "base_price" SET NOT NULL;
COMMIT;
