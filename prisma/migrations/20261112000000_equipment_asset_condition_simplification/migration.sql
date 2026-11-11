-- Normalize existing asset and returned-rental condition data before replacing
-- the persisted enum. The application contract now accepts only GOOD/DAMAGED.
UPDATE "equipment_assets"
SET "condition" = 'GOOD'
WHERE "condition" IN ('NEW', 'FAIR', 'POOR');

UPDATE "equipment_rentals" AS rental
SET "return_assessment" = jsonb_set(
  rental."return_assessment",
  '{assetConditions}',
  COALESCE(
    (
      SELECT jsonb_agg(
        CASE
          WHEN entry.value->>'condition' IN ('NEW', 'FAIR', 'POOR')
            THEN jsonb_set(entry.value, '{condition}', '"GOOD"'::jsonb)
          ELSE entry.value
        END
        ORDER BY entry.ordinality
      )
      FROM jsonb_array_elements(rental."return_assessment"->'assetConditions')
        WITH ORDINALITY AS entry(value, ordinality)
    ),
    '[]'::jsonb
  )
)
WHERE rental."return_assessment" IS NOT NULL
  AND jsonb_typeof(rental."return_assessment"->'assetConditions') = 'array';

CREATE TYPE "EquipmentAssetCondition_new" AS ENUM ('GOOD', 'DAMAGED');

ALTER TABLE "equipment_assets"
  ALTER COLUMN "condition" DROP DEFAULT,
  ALTER COLUMN "condition" TYPE "EquipmentAssetCondition_new"
    USING ("condition"::text::"EquipmentAssetCondition_new"),
  ALTER COLUMN "condition" SET DEFAULT 'GOOD'::"EquipmentAssetCondition_new";

DROP TYPE "EquipmentAssetCondition";
ALTER TYPE "EquipmentAssetCondition_new" RENAME TO "EquipmentAssetCondition";
