ALTER TABLE "staff_departments"
ADD COLUMN "housekeepingEnabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "housekeeping_tasks"
ADD COLUMN "assigned_to_staff_id" UUID;

UPDATE "housekeeping_tasks" AS task
SET "assigned_to_staff_id" = staff."id"
FROM "staff_profiles" AS staff
WHERE staff."userId" = task."assigned_to_user_id";

DROP INDEX "housekeeping_tasks_assigned_to_user_id_status_idx";

ALTER TABLE "housekeeping_tasks"
DROP CONSTRAINT "housekeeping_tasks_assigned_to_user_id_fkey";

ALTER TABLE "housekeeping_tasks"
DROP COLUMN "assigned_to_user_id";

CREATE INDEX "housekeeping_tasks_assigned_to_staff_id_status_idx"
ON "housekeeping_tasks"("assigned_to_staff_id", "status");

ALTER TABLE "housekeeping_tasks"
ADD CONSTRAINT "housekeeping_tasks_assigned_to_staff_id_fkey"
FOREIGN KEY ("assigned_to_staff_id") REFERENCES "staff_profiles"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
