ALTER TYPE "EquipmentPricingMode" ADD VALUE 'PER_INTERVAL';
ALTER TABLE "resort_settings"
 ADD COLUMN "rental_opening_time" VARCHAR(5) NOT NULL DEFAULT '06:00',
 ADD COLUMN "rental_cutoff_time" VARCHAR(5) NOT NULL DEFAULT '17:00',
 ADD CONSTRAINT "rental_hours_check" CHECK (
 "rental_opening_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
 "rental_cutoff_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
 "rental_opening_time" < "rental_cutoff_time");
ALTER TABLE "equipment_types" ADD COLUMN "rental_interval_minutes" INTEGER,
 ADD CONSTRAINT "equipment_rental_interval_check" CHECK (
 CASE WHEN "pricing_mode"::text = 'PER_INTERVAL'
 THEN "rental_interval_minutes" IS NOT NULL AND "rental_interval_minutes" BETWEEN 1 AND 1440
 ELSE "rental_interval_minutes" IS NULL END);
