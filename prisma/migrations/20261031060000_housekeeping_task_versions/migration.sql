ALTER TABLE "housekeeping_tasks"
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "housekeeping_tasks"
ADD CONSTRAINT "housekeeping_tasks_version_check" CHECK ("version" > 0);
