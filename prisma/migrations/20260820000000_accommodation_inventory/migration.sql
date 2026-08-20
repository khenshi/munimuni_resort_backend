-- CreateEnum
CREATE TYPE "AccommodationTypeStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "AccommodationUnitStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'MAINTENANCE');

-- CreateTable
CREATE TABLE "accommodation_types" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(1000),
    "max_guests" INTEGER NOT NULL,
    "status" "AccommodationTypeStatus" NOT NULL DEFAULT 'INACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "accommodation_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accommodation_units" (
    "id" UUID NOT NULL,
    "accommodation_type_id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(1000),
    "status" "AccommodationUnitStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "accommodation_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "amenities" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "amenities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accommodation_type_amenities" (
    "accommodation_type_id" UUID NOT NULL,
    "amenity_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "accommodation_type_amenities_pkey" PRIMARY KEY ("accommodation_type_id", "amenity_id")
);

CREATE UNIQUE INDEX "accommodation_types_name_key" ON "accommodation_types"("name");
CREATE INDEX "accommodation_types_status_idx" ON "accommodation_types"("status");
CREATE UNIQUE INDEX "accommodation_units_code_key" ON "accommodation_units"("code");
CREATE INDEX "accommodation_units_accommodation_type_id_status_idx" ON "accommodation_units"("accommodation_type_id", "status");
CREATE INDEX "accommodation_units_status_idx" ON "accommodation_units"("status");
CREATE UNIQUE INDEX "amenities_name_key" ON "amenities"("name");
CREATE INDEX "amenities_is_active_idx" ON "amenities"("is_active");
CREATE INDEX "accommodation_type_amenities_amenity_id_idx" ON "accommodation_type_amenities"("amenity_id");

ALTER TABLE "accommodation_units" ADD CONSTRAINT "accommodation_units_accommodation_type_id_fkey" FOREIGN KEY ("accommodation_type_id") REFERENCES "accommodation_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "accommodation_type_amenities" ADD CONSTRAINT "accommodation_type_amenities_accommodation_type_id_fkey" FOREIGN KEY ("accommodation_type_id") REFERENCES "accommodation_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accommodation_type_amenities" ADD CONSTRAINT "accommodation_type_amenities_amenity_id_fkey" FOREIGN KEY ("amenity_id") REFERENCES "amenities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
