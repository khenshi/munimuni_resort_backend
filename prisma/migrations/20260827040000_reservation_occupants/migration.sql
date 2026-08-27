CREATE TYPE "ReservationOccupantCategory" AS ENUM ('ADULT', 'MINOR');

CREATE TABLE "reservation_occupants" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "first_name" VARCHAR(100) NOT NULL,
    "last_name" VARCHAR(100) NOT NULL,
    "category" "ReservationOccupantCategory" NOT NULL,
    "date_of_birth" DATE,
    "email" VARCHAR(320),
    "phone" VARCHAR(30),
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reservation_occupants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reservation_occupants_position_nonnegative" CHECK ("position" >= 0)
);

CREATE UNIQUE INDEX "reservation_occupants_reservation_id_position_key"
ON "reservation_occupants"("reservation_id", "position");
CREATE INDEX "reservation_occupants_reservation_id_idx"
ON "reservation_occupants"("reservation_id");

ALTER TABLE "reservation_occupants"
ADD CONSTRAINT "reservation_occupants_reservation_id_fkey"
FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
