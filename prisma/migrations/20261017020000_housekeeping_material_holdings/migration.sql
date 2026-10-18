ALTER TYPE "HousekeepingMaterialKind" RENAME VALUE 'LINEN' TO 'REUSABLE';
ALTER TYPE "HousekeepingMaterialMovementType" ADD VALUE 'TRANSFER';
ALTER TYPE "HousekeepingMaterialMovementType" ADD VALUE 'CONSUME';
ALTER TYPE "HousekeepingMaterialMovementType" ADD VALUE 'DISPOSE';
CREATE TYPE "HousekeepingMaterialLocation" AS ENUM ('ROOM', 'LAUNDRY', 'MAINTENANCE', 'GENERAL_USE');

ALTER TABLE "housekeeping_materials" ADD COLUMN "in_use_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0;
ALTER TABLE "housekeeping_materials" ADD CONSTRAINT "housekeeping_materials_in_use_check" CHECK ("in_use_quantity" >= 0);

CREATE TABLE "housekeeping_material_holdings" (
    "id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "origin_movement_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "location" "HousekeepingMaterialLocation" NOT NULL,
    "accommodation_unit_id" UUID,
    "housekeeping_task_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "housekeeping_material_holdings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "housekeeping_material_holdings_quantity_check" CHECK ("quantity" >= 0),
    CONSTRAINT "housekeeping_material_holdings_location_check" CHECK (
      ("location" = 'ROOM' AND "accommodation_unit_id" IS NOT NULL) OR
      ("location" <> 'ROOM' AND "accommodation_unit_id" IS NULL)
    ),
    CONSTRAINT "housekeeping_material_holdings_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_material_holdings_origin_movement_id_fkey" FOREIGN KEY ("origin_movement_id") REFERENCES "housekeeping_material_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_material_holdings_accommodation_unit_id_fkey" FOREIGN KEY ("accommodation_unit_id") REFERENCES "accommodation_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_material_holdings_housekeeping_task_id_fkey" FOREIGN KEY ("housekeeping_task_id") REFERENCES "housekeeping_tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "housekeeping_material_holdings_material_id_quantity_idx" ON "housekeeping_material_holdings"("material_id", "quantity");
CREATE INDEX "housekeeping_material_holdings_location_accommodation_unit__idx" ON "housekeeping_material_holdings"("location", "accommodation_unit_id");
CREATE INDEX "housekeeping_material_holdings_housekeeping_task_id_idx" ON "housekeeping_material_holdings"("housekeeping_task_id");
CREATE INDEX "housekeeping_material_holdings_origin_movement_id_idx" ON "housekeeping_material_holdings"("origin_movement_id");

ALTER TABLE "housekeeping_material_movement_lines"
  ADD COLUMN "before_in_use_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN "after_in_use_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN "source_holding_id" UUID,
  ADD COLUMN "destination_holding_id" UUID;
ALTER TABLE "housekeeping_material_movement_lines"
  ALTER COLUMN "before_in_use_quantity" DROP DEFAULT,
  ALTER COLUMN "after_in_use_quantity" DROP DEFAULT,
  ADD CONSTRAINT "housekeeping_material_movement_lines_in_use_check" CHECK ("before_in_use_quantity" >= 0 AND "after_in_use_quantity" >= 0),
  ADD CONSTRAINT "housekeeping_material_movement_lines_source_holding_id_fkey" FOREIGN KEY ("source_holding_id") REFERENCES "housekeeping_material_holdings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "housekeeping_material_movement_lines_destination_holding_i_fkey" FOREIGN KEY ("destination_holding_id") REFERENCES "housekeeping_material_holdings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
