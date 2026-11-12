CREATE TYPE "HousekeepingMaterialPurpose" AS ENUM ('WORK_SUPPLY', 'LINEN');

ALTER TABLE "housekeeping_materials"
  ADD COLUMN "purpose" "HousekeepingMaterialPurpose" NOT NULL DEFAULT 'WORK_SUPPLY';

DROP INDEX IF EXISTS "housekeeping_materials_kind_status_idx";
CREATE INDEX "housekeeping_materials_kind_purpose_status_idx"
  ON "housekeeping_materials"("kind", "purpose", "status");

ALTER TABLE "housekeeping_material_movements"
  ADD COLUMN "reservation_id" UUID;

ALTER TABLE "housekeeping_material_movements"
  ADD CONSTRAINT "housekeeping_material_movements_reservation_fkey"
  FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "housekeeping_material_movements_reservation_created_at_idx"
  ON "housekeeping_material_movements"("reservation_id", "created_at");

CREATE UNIQUE INDEX "housekeeping_checkout_task_reservation_unit_key"
  ON "housekeeping_tasks"("reservation_id", "accommodation_unit_id")
  WHERE "source" = 'CHECKOUT' AND "reservation_id" IS NOT NULL;

DROP TABLE IF EXISTS "housekeeping_task_room_inspections" CASCADE;
DROP TABLE IF EXISTS "housekeeping_task_room_material_targets" CASCADE;
DROP TABLE IF EXISTS "accommodation_unit_material_additions" CASCADE;

CREATE TABLE "reservation_room_material_inspections" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "accommodation_unit_id" UUID NOT NULL,
    "inspected_by_user_id" UUID NOT NULL,
    "inspected_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_room_material_inspections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reservation_room_material_inspections_reservation_id_fkey"
      FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reservation_room_material_inspections_accommodation_unit_id_fkey"
      FOREIGN KEY ("accommodation_unit_id") REFERENCES "accommodation_units"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reservation_room_material_inspections_inspected_by_user_id_fkey"
      FOREIGN KEY ("inspected_by_user_id") REFERENCES "users"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "reservation_room_material_inspections_reservation_id_accommodation_unit_id_key"
  ON "reservation_room_material_inspections"("reservation_id", "accommodation_unit_id");
CREATE INDEX "reservation_room_material_inspections_inspected_by_user_id_inspected_at_idx"
  ON "reservation_room_material_inspections"("inspected_by_user_id", "inspected_at");

CREATE TABLE "reservation_room_material_inspection_lines" (
    "inspection_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "usable_quantity" DECIMAL(14,3) NOT NULL,
    "damaged_quantity" DECIMAL(14,3) NOT NULL,
    "missing_quantity" DECIMAL(14,3) NOT NULL,
    "note" VARCHAR(500),

    CONSTRAINT "reservation_room_material_inspection_lines_pkey" PRIMARY KEY ("inspection_id", "material_id"),
    CONSTRAINT "reservation_room_material_inspection_lines_usable_quantity_check" CHECK ("usable_quantity" >= 0),
    CONSTRAINT "reservation_room_material_inspection_lines_damaged_quantity_check" CHECK ("damaged_quantity" >= 0),
    CONSTRAINT "reservation_room_material_inspection_lines_missing_quantity_check" CHECK ("missing_quantity" >= 0),
    CONSTRAINT "reservation_room_material_inspection_lines_inspection_id_fkey"
      FOREIGN KEY ("inspection_id") REFERENCES "reservation_room_material_inspections"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "reservation_room_material_inspection_lines_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "reservation_room_material_inspection_lines_material_id_idx"
  ON "reservation_room_material_inspection_lines"("material_id");
