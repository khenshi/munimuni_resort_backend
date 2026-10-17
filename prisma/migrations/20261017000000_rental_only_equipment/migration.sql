BEGIN;

ALTER TABLE "equipment_types"
  DROP CONSTRAINT "equipment_types_rental_policy_valid",
  DROP COLUMN "is_rentable",
  ALTER COLUMN "rental_price" SET NOT NULL,
  ALTER COLUMN "pricing_mode" SET NOT NULL,
  ADD CONSTRAINT "equipment_types_rental_price_positive" CHECK ("rental_price" > 0);

COMMIT;
