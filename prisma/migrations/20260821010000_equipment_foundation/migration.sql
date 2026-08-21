-- CreateEnum
CREATE TYPE "EquipmentTrackingMode" AS ENUM ('INDIVIDUAL', 'QUANTITY');

-- CreateEnum
CREATE TYPE "EquipmentPricingMode" AS ENUM ('PER_USE', 'PER_HOUR', 'PER_DAY');

-- CreateEnum
CREATE TYPE "EquipmentTypeStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "EquipmentAssetCondition" AS ENUM ('NEW', 'GOOD', 'FAIR', 'POOR', 'DAMAGED');

-- CreateEnum
CREATE TYPE "EquipmentAssetStatus" AS ENUM ('AVAILABLE', 'MAINTENANCE', 'RETIRED');

-- CreateTable
CREATE TABLE "equipment_categories" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "equipment_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_types" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(1000),
    "tracking_mode" "EquipmentTrackingMode" NOT NULL,
    "capacity" INTEGER,
    "is_rentable" BOOLEAN NOT NULL DEFAULT false,
    "rental_price" DECIMAL(12,2),
    "pricing_mode" "EquipmentPricingMode",
    "total_quantity" INTEGER,
    "unavailable_quantity" INTEGER,
    "status" "EquipmentTypeStatus" NOT NULL DEFAULT 'INACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "equipment_types_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "equipment_types_capacity_positive" CHECK ("capacity" IS NULL OR "capacity" > 0),
    CONSTRAINT "equipment_types_rental_policy_valid" CHECK (
        ("is_rentable" = true AND "rental_price" > 0 AND "pricing_mode" IS NOT NULL) OR
        ("is_rentable" = false AND "rental_price" IS NULL AND "pricing_mode" IS NULL)
    ),
    CONSTRAINT "equipment_types_stock_valid" CHECK (
        ("tracking_mode" = 'INDIVIDUAL' AND "total_quantity" IS NULL AND "unavailable_quantity" IS NULL) OR
        ("tracking_mode" = 'QUANTITY' AND "total_quantity" IS NOT NULL AND "total_quantity" >= 0 AND "unavailable_quantity" IS NOT NULL AND "unavailable_quantity" >= 0 AND "unavailable_quantity" <= "total_quantity")
    )
);

-- CreateTable
CREATE TABLE "equipment_assets" (
    "id" UUID NOT NULL,
    "equipment_type_id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "condition" "EquipmentAssetCondition" NOT NULL DEFAULT 'GOOD',
    "status" "EquipmentAssetStatus" NOT NULL DEFAULT 'AVAILABLE',
    "notes" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "equipment_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "equipment_categories_name_key" ON "equipment_categories"("name");
CREATE INDEX "equipment_categories_is_active_idx" ON "equipment_categories"("is_active");
CREATE UNIQUE INDEX "equipment_types_name_key" ON "equipment_types"("name");
CREATE INDEX "equipment_types_category_id_status_idx" ON "equipment_types"("category_id", "status");
CREATE INDEX "equipment_types_tracking_mode_status_idx" ON "equipment_types"("tracking_mode", "status");
CREATE UNIQUE INDEX "equipment_assets_code_key" ON "equipment_assets"("code");
CREATE INDEX "equipment_assets_equipment_type_id_status_idx" ON "equipment_assets"("equipment_type_id", "status");
CREATE INDEX "equipment_assets_condition_idx" ON "equipment_assets"("condition");

ALTER TABLE "equipment_types" ADD CONSTRAINT "equipment_types_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "equipment_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "equipment_assets" ADD CONSTRAINT "equipment_assets_equipment_type_id_fkey" FOREIGN KEY ("equipment_type_id") REFERENCES "equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
