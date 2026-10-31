ALTER TABLE "housekeeping_task_types"
  ADD COLUMN "include_room_materials" BOOLEAN NOT NULL DEFAULT false;

UPDATE "housekeeping_task_types"
SET "include_room_materials" = true
WHERE "code" IN ('POST_CHECKOUT', 'ROUTINE_CLEANING', 'DEEP_CLEANING');

CREATE TABLE "housekeeping_task_material_requirements" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "housekeeping_task_material_requirements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "housekeeping_task_material_requirements_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "housekeeping_task_material_requirements_task_id_material_id_key"
      UNIQUE ("task_id", "material_id"),
    CONSTRAINT "housekeeping_task_material_requirements_task_id_fkey"
      FOREIGN KEY ("task_id") REFERENCES "housekeeping_tasks"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_material_requirements_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "housekeeping_task_material_requirements_material_id_idx"
  ON "housekeeping_task_material_requirements"("material_id");

WITH requirement_sources AS (
  SELECT
    task.id AS task_id,
    template.material_id,
    template.quantity
  FROM "housekeeping_tasks" AS task
  JOIN "housekeeping_task_types" AS task_type
    ON task_type.id = task.task_type_id
  JOIN "housekeeping_task_type_materials" AS template
    ON template.task_type_id = task_type.id
  WHERE task.status = 'PENDING'

  UNION ALL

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
INSERT INTO "housekeeping_task_material_requirements" (
  "id",
  "task_id",
  "material_id",
  "quantity",
  "created_at",
  "updated_at"
)
SELECT
  gen_random_uuid(),
  task_id,
  material_id,
  SUM(quantity),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM requirement_sources
GROUP BY task_id, material_id;
