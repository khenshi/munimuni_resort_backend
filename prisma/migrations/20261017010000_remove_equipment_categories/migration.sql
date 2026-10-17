BEGIN;

ALTER TABLE "equipment_types"
  DROP CONSTRAINT "equipment_types_category_id_fkey",
  DROP COLUMN "category_id";

DROP TABLE "equipment_categories";

CREATE INDEX "equipment_types_status_idx" ON "equipment_types"("status");

COMMIT;
