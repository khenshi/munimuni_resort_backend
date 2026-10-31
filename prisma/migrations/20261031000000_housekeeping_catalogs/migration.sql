CREATE TABLE "housekeeping_material_units" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "symbol" VARCHAR(16),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "housekeeping_material_units_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "housekeeping_material_units_code_key"
  ON "housekeeping_material_units"("code");
CREATE INDEX "housekeeping_material_units_is_active_idx"
  ON "housekeeping_material_units"("is_active");

INSERT INTO "housekeeping_material_units" ("id", "code", "name", "symbol", "created_at", "updated_at")
VALUES
  (gen_random_uuid(), 'PIECE', 'Piece', 'pc', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'SET', 'Set', 'set', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'PAIR', 'Pair', 'pr', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'BOTTLE', 'Bottle', 'btl', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'BOX', 'Box', 'box', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'PACK', 'Pack', 'pk', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'BAG', 'Bag', 'bag', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ROLL', 'Roll', 'roll', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'LITER', 'Liter', 'L', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'KILOGRAM', 'Kilogram', 'kg', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

ALTER TABLE "housekeeping_materials" ADD COLUMN "unit_id" UUID;

INSERT INTO "housekeeping_material_units" ("id", "code", "name", "symbol", "created_at", "updated_at")
SELECT gen_random_uuid(), normalized.code, normalized.code, normalized.code,
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT upper(trim("unit_of_measure")) AS code
  FROM "housekeeping_materials"
) AS normalized
WHERE normalized.code <> ''
ON CONFLICT ("code") DO NOTHING;

UPDATE "housekeeping_materials" AS material
SET "unit_id" = unit.id
FROM "housekeeping_material_units" AS unit
WHERE unit.code = upper(trim(material."unit_of_measure"));

ALTER TABLE "housekeeping_materials"
  ALTER COLUMN "unit_id" SET NOT NULL;
ALTER TABLE "housekeeping_materials"
  DROP COLUMN "unit_of_measure";

CREATE INDEX "housekeeping_materials_unit_id_idx"
  ON "housekeeping_materials"("unit_id");

ALTER TABLE "housekeeping_materials"
  ADD CONSTRAINT "housekeeping_materials_unit_id_fkey"
  FOREIGN KEY ("unit_id") REFERENCES "housekeeping_material_units"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "housekeeping_task_types" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "default_priority" "HousekeepingTaskPriority" NOT NULL DEFAULT 'NORMAL',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "housekeeping_task_types_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "housekeeping_task_types_code_key"
  ON "housekeeping_task_types"("code");
CREATE INDEX "housekeeping_task_types_is_active_idx"
  ON "housekeeping_task_types"("is_active");

CREATE TABLE "housekeeping_task_type_materials" (
    "task_type_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "housekeeping_task_type_materials_pkey" PRIMARY KEY ("task_type_id", "material_id"),
    CONSTRAINT "housekeeping_task_type_materials_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "housekeeping_task_type_materials_task_type_id_fkey"
      FOREIGN KEY ("task_type_id") REFERENCES "housekeeping_task_types"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_type_materials_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "housekeeping_task_type_materials_material_id_idx"
  ON "housekeeping_task_type_materials"("material_id");

ALTER TABLE "housekeeping_tasks" ADD COLUMN "task_type_id" UUID;
CREATE INDEX "housekeeping_tasks_task_type_id_idx"
  ON "housekeeping_tasks"("task_type_id");
ALTER TABLE "housekeeping_tasks"
  ADD CONSTRAINT "housekeeping_tasks_task_type_id_fkey"
  FOREIGN KEY ("task_type_id") REFERENCES "housekeeping_task_types"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "housekeeping_task_types" ("id", "code", "name", "description", "default_priority", "is_active", "is_system", "created_at", "updated_at")
VALUES
  (gen_random_uuid(), 'POST_CHECKOUT', 'Post-Checkout Cleaning', 'Turnover cleaning created after a guest checks out', 'NORMAL', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ROUTINE_CLEANING', 'Routine Cleaning', 'Standard scheduled room cleaning', 'NORMAL', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'DEEP_CLEANING', 'Deep Cleaning', 'Extended cleaning that requires additional work', 'HIGH', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'GENERAL', 'General Housekeeping', 'Other housekeeping work', 'NORMAL', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

UPDATE "housekeeping_tasks" AS task
SET "task_type_id" = task_type.id
FROM "housekeeping_task_types" AS task_type
WHERE task."task_type_id" IS NULL
  AND task_type."code" = CASE task."source"
    WHEN 'CHECKOUT' THEN 'POST_CHECKOUT'
    ELSE 'GENERAL'
  END;

CREATE TABLE "accommodation_type_material_standards" (
    "accommodation_type_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "unit_id" UUID,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accommodation_type_material_standards_pkey" PRIMARY KEY ("accommodation_type_id", "material_id"),
    CONSTRAINT "accommodation_type_material_standards_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "accommodation_type_material_standards_accommodation_type_id_fkey"
      FOREIGN KEY ("accommodation_type_id") REFERENCES "accommodation_types"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "accommodation_type_material_standards_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "accommodation_type_material_standards_unit_id_fkey"
      FOREIGN KEY ("unit_id") REFERENCES "housekeeping_material_units"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "accommodation_type_material_standards_material_id_idx"
  ON "accommodation_type_material_standards"("material_id");
CREATE INDEX "accommodation_type_material_standards_unit_id_idx"
  ON "accommodation_type_material_standards"("unit_id");

CREATE TABLE "accommodation_unit_material_additions" (
    "accommodation_unit_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accommodation_unit_material_additions_pkey" PRIMARY KEY ("accommodation_unit_id", "material_id"),
    CONSTRAINT "accommodation_unit_material_additions_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "accommodation_unit_material_additions_accommodation_unit_id_fkey"
      FOREIGN KEY ("accommodation_unit_id") REFERENCES "accommodation_units"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "accommodation_unit_material_additions_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "accommodation_unit_material_additions_material_id_idx"
  ON "accommodation_unit_material_additions"("material_id");

CREATE TYPE "HousekeepingTaskDispositionType" AS ENUM (
  'CONSUME', 'RETURN_TO_STOCK', 'KEEP_IN_ROOM', 'TRANSFER', 'DISPOSE'
);

CREATE TABLE "housekeeping_task_dispositions" (
    "id" UUID NOT NULL,
    "housekeeping_task_id" UUID NOT NULL,
    "source_holding_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "type" "HousekeepingTaskDispositionType" NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "destination_location" "HousekeepingMaterialLocation",
    "reason" VARCHAR(500),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "housekeeping_task_dispositions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "housekeeping_task_dispositions_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "housekeeping_task_dispositions_housekeeping_task_id_fkey"
      FOREIGN KEY ("housekeeping_task_id") REFERENCES "housekeeping_tasks"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_dispositions_source_holding_id_fkey"
      FOREIGN KEY ("source_holding_id") REFERENCES "housekeeping_material_holdings"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_dispositions_material_id_fkey"
      FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_dispositions_created_by_user_id_fkey"
      FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "housekeeping_task_dispositions_housekeeping_task_id_created_at_idx"
  ON "housekeeping_task_dispositions"("housekeeping_task_id", "created_at");
CREATE INDEX "housekeeping_task_dispositions_source_holding_id_idx"
  ON "housekeeping_task_dispositions"("source_holding_id");
CREATE INDEX "housekeeping_task_dispositions_material_id_created_at_idx"
  ON "housekeeping_task_dispositions"("material_id", "created_at");

DROP INDEX "housekeeping_tasks_one_open_per_unit_idx";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "housekeeping_tasks"
    WHERE "status" = 'IN_PROGRESS'
    GROUP BY "accommodation_unit_id"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enable one-in-progress housekeeping task per room while duplicate in-progress tasks exist';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM "housekeeping_tasks"
    WHERE "source" = 'CHECKOUT' AND "reservation_id" IS NOT NULL
    GROUP BY "reservation_id", "accommodation_unit_id"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enable checkout idempotency while duplicate checkout tasks exist for a reservation and room';
  END IF;
END $$;

CREATE UNIQUE INDEX "housekeeping_tasks_one_in_progress_per_unit_idx"
  ON "housekeeping_tasks"("accommodation_unit_id")
  WHERE "status" = 'IN_PROGRESS';

CREATE UNIQUE INDEX "housekeeping_tasks_checkout_reservation_unit_idx"
  ON "housekeeping_tasks"("reservation_id", "accommodation_unit_id")
  WHERE "source" = 'CHECKOUT' AND "reservation_id" IS NOT NULL;
