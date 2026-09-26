CREATE TYPE "HousekeepingMaterialKind" AS ENUM ('CONSUMABLE', 'LINEN');
CREATE TYPE "HousekeepingMaterialStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "HousekeepingMaterialMovementType" AS ENUM ('STOCK_IN', 'ISSUE', 'RETURN_TO_STOCK', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT');

CREATE TABLE "housekeeping_materials" (
    "id" UUID NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(1000),
    "kind" "HousekeepingMaterialKind" NOT NULL,
    "unit_of_measure" VARCHAR(32) NOT NULL,
    "low_stock_threshold" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "on_hand_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "status" "HousekeepingMaterialStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "housekeeping_materials_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "housekeeping_materials_threshold_check" CHECK ("low_stock_threshold" >= 0),
    CONSTRAINT "housekeeping_materials_on_hand_check" CHECK ("on_hand_quantity" >= 0)
);

CREATE UNIQUE INDEX "housekeeping_materials_sku_key" ON "housekeeping_materials"("sku");
CREATE INDEX "housekeeping_materials_kind_status_idx" ON "housekeeping_materials"("kind", "status");
CREATE INDEX "housekeeping_materials_status_idx" ON "housekeeping_materials"("status");

CREATE TABLE "housekeeping_material_movements" (
    "id" UUID NOT NULL,
    "type" "HousekeepingMaterialMovementType" NOT NULL,
    "housekeeping_task_id" UUID,
    "source_movement_id" UUID,
    "reference" VARCHAR(150),
    "reason" VARCHAR(500),
    "idempotency_key" UUID NOT NULL,
    "idempotency_fingerprint" VARCHAR(64) NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "housekeeping_material_movements_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "housekeeping_material_movements_idempotency_key_key" ON "housekeeping_material_movements"("idempotency_key");
CREATE INDEX "housekeeping_material_movements_type_created_at_idx" ON "housekeeping_material_movements"("type", "created_at");
CREATE INDEX "housekeeping_material_movements_task_created_at_idx" ON "housekeeping_material_movements"("housekeeping_task_id", "created_at");
CREATE INDEX "housekeeping_material_movements_actor_created_at_idx" ON "housekeeping_material_movements"("created_by_user_id", "created_at");
CREATE INDEX "housekeeping_material_movements_source_idx" ON "housekeeping_material_movements"("source_movement_id");

CREATE TABLE "housekeeping_material_movement_lines" (
    "id" UUID NOT NULL,
    "movement_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "before_quantity" DECIMAL(14,3) NOT NULL,
    "after_quantity" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "housekeeping_material_movement_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "housekeeping_material_movement_lines_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "housekeeping_material_movement_lines_before_check" CHECK ("before_quantity" >= 0),
    CONSTRAINT "housekeeping_material_movement_lines_after_check" CHECK ("after_quantity" >= 0)
);

CREATE UNIQUE INDEX "housekeeping_material_movement_lines_movement_id_material_id_key" ON "housekeeping_material_movement_lines"("movement_id", "material_id");
CREATE INDEX "housekeeping_material_movement_lines_material_id_id_idx" ON "housekeeping_material_movement_lines"("material_id", "id");

ALTER TABLE "housekeeping_material_movements" ADD CONSTRAINT "housekeeping_material_movements_task_fkey"
  FOREIGN KEY ("housekeeping_task_id") REFERENCES "housekeeping_tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_material_movements" ADD CONSTRAINT "housekeeping_material_movements_source_fkey"
  FOREIGN KEY ("source_movement_id") REFERENCES "housekeeping_material_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_material_movements" ADD CONSTRAINT "housekeeping_material_movements_actor_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_material_movement_lines" ADD CONSTRAINT "housekeeping_material_movement_lines_movement_fkey"
  FOREIGN KEY ("movement_id") REFERENCES "housekeeping_material_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_material_movement_lines" ADD CONSTRAINT "housekeeping_material_movement_lines_material_fkey"
  FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
