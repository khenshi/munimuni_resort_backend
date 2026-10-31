CREATE TABLE "housekeeping_task_room_inspections" (
    "task_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "usable_quantity" DECIMAL(14,3) NOT NULL,
    "missing_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "damaged_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "note" VARCHAR(500),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "housekeeping_task_room_inspections_pkey" PRIMARY KEY ("task_id", "material_id"),
    CONSTRAINT "housekeeping_task_room_inspections_usable_quantity_check" CHECK ("usable_quantity" >= 0),
    CONSTRAINT "housekeeping_task_room_inspections_missing_quantity_check" CHECK ("missing_quantity" >= 0),
    CONSTRAINT "housekeeping_task_room_inspections_damaged_quantity_check" CHECK ("damaged_quantity" >= 0),
    CONSTRAINT "housekeeping_task_room_inspections_task_id_fkey"
      FOREIGN KEY ("task_id") REFERENCES "housekeeping_tasks"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_room_inspections_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_room_inspections_created_by_user_id_fkey"
      FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "housekeeping_task_room_inspections_material_id_idx"
  ON "housekeeping_task_room_inspections"("material_id");

CREATE INDEX "housekeeping_task_room_inspections_created_by_user_id_idx"
  ON "housekeeping_task_room_inspections"("created_by_user_id");
