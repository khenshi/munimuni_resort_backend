CREATE TABLE "housekeeping_task_room_material_targets" (
    "task_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "housekeeping_task_room_material_targets_pkey" PRIMARY KEY ("task_id", "material_id"),
    CONSTRAINT "housekeeping_task_room_material_targets_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "housekeeping_task_room_material_targets_task_id_fkey"
      FOREIGN KEY ("task_id") REFERENCES "housekeeping_tasks"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_room_material_targets_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "housekeeping_task_room_material_targets_material_id_idx"
  ON "housekeeping_task_room_material_targets"("material_id");

WITH room_target_sources AS (
  SELECT
    task.id AS task_id,
    standard.material_id,
    standard.quantity
  FROM "housekeeping_tasks" AS task
  JOIN "housekeeping_task_types" AS task_type
    ON task_type.id = task.task_type_id
   AND task_type.include_room_materials = true
  JOIN "accommodation_units" AS unit
    ON unit.id = task.accommodation_unit_id
  JOIN "accommodation_type_material_standards" AS standard
    ON standard.accommodation_type_id = unit.accommodation_type_id
  WHERE task.status = 'PENDING'

  UNION ALL

  SELECT
    task.id AS task_id,
    addition.material_id,
    addition.quantity
  FROM "housekeeping_tasks" AS task
  JOIN "housekeeping_task_types" AS task_type
    ON task_type.id = task.task_type_id
   AND task_type.include_room_materials = true
  JOIN "accommodation_unit_material_additions" AS addition
    ON addition.accommodation_unit_id = task.accommodation_unit_id
  WHERE task.status = 'PENDING'
)
INSERT INTO "housekeeping_task_room_material_targets" (
  "task_id",
  "material_id",
  "quantity",
  "created_at",
  "updated_at"
)
SELECT
  task_id,
  material_id,
  SUM(quantity),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM room_target_sources
GROUP BY task_id, material_id;
