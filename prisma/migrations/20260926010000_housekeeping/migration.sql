CREATE TYPE "HousekeepingTaskSource" AS ENUM ('CHECKOUT', 'MANUAL');
CREATE TYPE "HousekeepingTaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "HousekeepingTaskPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

CREATE TABLE "housekeeping_tasks" (
    "id" UUID NOT NULL,
    "accommodation_unit_id" UUID NOT NULL,
    "reservation_id" UUID,
    "source" "HousekeepingTaskSource" NOT NULL DEFAULT 'MANUAL',
    "status" "HousekeepingTaskStatus" NOT NULL DEFAULT 'PENDING',
    "priority" "HousekeepingTaskPriority" NOT NULL DEFAULT 'NORMAL',
    "notes" VARCHAR(2000),
    "assigned_to_user_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3),
    "started_by_user_id" UUID,
    "completed_at" TIMESTAMPTZ(3),
    "completed_by_user_id" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_user_id" UUID,
    "cancellation_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "housekeeping_tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "housekeeping_tasks_cancel_reason_check" CHECK ("status" <> 'CANCELLED' OR "cancellation_reason" IS NOT NULL)
);

CREATE INDEX "housekeeping_tasks_accommodation_unit_id_status_idx" ON "housekeeping_tasks"("accommodation_unit_id", "status");
CREATE INDEX "housekeeping_tasks_status_priority_created_at_idx" ON "housekeeping_tasks"("status", "priority", "created_at");
CREATE INDEX "housekeeping_tasks_assigned_to_user_id_status_idx" ON "housekeeping_tasks"("assigned_to_user_id", "status");
CREATE INDEX "housekeeping_tasks_reservation_id_idx" ON "housekeeping_tasks"("reservation_id");
CREATE UNIQUE INDEX "housekeeping_tasks_one_open_per_unit_idx" ON "housekeeping_tasks"("accommodation_unit_id") WHERE "status" IN ('PENDING', 'IN_PROGRESS');

ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_accommodation_unit_id_fkey"
  FOREIGN KEY ("accommodation_unit_id") REFERENCES "accommodation_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_reservation_id_fkey"
  FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_assigned_to_user_id_fkey"
  FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_started_by_user_id_fkey"
  FOREIGN KEY ("started_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_completed_by_user_id_fkey"
  FOREIGN KEY ("completed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_cancelled_by_user_id_fkey"
  FOREIGN KEY ("cancelled_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
