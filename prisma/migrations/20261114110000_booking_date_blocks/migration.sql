CREATE TYPE "BookingDateBlockStatus" AS ENUM ('ACTIVE', 'INACTIVE');

CREATE TABLE "booking_date_blocks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "reason" VARCHAR(500),
    "status" "BookingDateBlockStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" UUID NOT NULL,
    "deactivated_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivated_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_date_blocks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "booking_date_blocks_date_range_check" CHECK ("end_date" > "start_date"),
    CONSTRAINT "booking_date_blocks_created_by_user_id_fkey"
      FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "booking_date_blocks_deactivated_by_user_id_fkey"
      FOREIGN KEY ("deactivated_by_user_id") REFERENCES "users"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "booking_date_blocks_status_start_date_end_date_idx"
  ON "booking_date_blocks"("status", "start_date", "end_date");

CREATE INDEX "booking_date_blocks_created_by_user_id_created_at_idx"
  ON "booking_date_blocks"("created_by_user_id", "created_at");
