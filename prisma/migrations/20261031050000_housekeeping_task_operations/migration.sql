CREATE TYPE "HousekeepingTaskOperationAction" AS ENUM ('START', 'COMPLETE', 'CANCEL');

CREATE TABLE "housekeeping_task_operations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "task_id" UUID NOT NULL,
    "operation_key" UUID NOT NULL,
    "action" "HousekeepingTaskOperationAction" NOT NULL,
    "intent_fingerprint" VARCHAR(64) NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "housekeeping_task_operations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "housekeeping_task_operations_operation_key_key" UNIQUE ("operation_key"),
    CONSTRAINT "housekeeping_task_operations_task_id_fkey"
      FOREIGN KEY ("task_id") REFERENCES "housekeeping_tasks"("id")
      ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "housekeeping_task_operations_actor_user_id_fkey"
      FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "housekeeping_task_operations_task_id_action_idx"
  ON "housekeeping_task_operations"("task_id", "action");

CREATE INDEX "housekeeping_task_operations_actor_user_id_idx"
  ON "housekeeping_task_operations"("actor_user_id");
