CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE "reservation_unit_assignments" (
    "id" UUID NOT NULL,
    "reservation_requirement_id" UUID NOT NULL,
    "accommodation_unit_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "blocks_availability" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_unit_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reservation_unit_assignments_valid_dates" CHECK ("end_date" > "start_date")
);

CREATE UNIQUE INDEX "reservation_unit_assignments_reservation_requirement_id_accommodation_unit_id_key"
ON "reservation_unit_assignments"("reservation_requirement_id", "accommodation_unit_id");

CREATE INDEX "reservation_unit_assignments_accommodation_unit_id_blocks_availability_idx"
ON "reservation_unit_assignments"("accommodation_unit_id", "blocks_availability");

ALTER TABLE "reservation_unit_assignments"
ADD CONSTRAINT "reservation_unit_assignments_reservation_requirement_id_fkey"
FOREIGN KEY ("reservation_requirement_id")
REFERENCES "reservation_accommodation_requirements"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "reservation_unit_assignments"
ADD CONSTRAINT "reservation_unit_assignments_accommodation_unit_id_fkey"
FOREIGN KEY ("accommodation_unit_id")
REFERENCES "accommodation_units"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "reservation_unit_assignments"
ADD CONSTRAINT "reservation_unit_assignments_no_blocking_overlap"
EXCLUDE USING gist (
  "accommodation_unit_id" WITH =,
  daterange("start_date", "end_date", '[)') WITH &&
)
WHERE ("blocks_availability");
