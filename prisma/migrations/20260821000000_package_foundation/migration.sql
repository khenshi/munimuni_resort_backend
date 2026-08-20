-- CreateEnum
CREATE TYPE "PackageType" AS ENUM ('DAY_TOUR', 'OVERNIGHT');

-- CreateEnum
CREATE TYPE "PackagePricingMode" AS ENUM ('PER_PERSON', 'FIXED');

-- CreateEnum
CREATE TYPE "PackageStatus" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE');

-- CreateTable
CREATE TABLE "packages" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "short_description" VARCHAR(300),
    "description" VARCHAR(3000),
    "type" "PackageType" NOT NULL,
    "pricing_mode" "PackagePricingMode" NOT NULL,
    "base_price" DECIMAL(12,2) NOT NULL,
    "included_guests" INTEGER,
    "max_guests" INTEGER NOT NULL,
    "status" "PackageStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "packages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "packages_base_price_positive" CHECK ("base_price" > 0),
    CONSTRAINT "packages_max_guests_positive" CHECK ("max_guests" > 0),
    CONSTRAINT "packages_included_guests_valid" CHECK (
        "included_guests" IS NULL OR
        ("included_guests" > 0 AND "included_guests" <= "max_guests")
    )
);

-- CreateTable
CREATE TABLE "package_accommodation_requirements" (
    "package_id" UUID NOT NULL,
    "accommodation_type_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "package_accommodation_requirements_pkey" PRIMARY KEY ("package_id", "accommodation_type_id"),
    CONSTRAINT "package_accommodation_requirements_quantity_positive" CHECK ("quantity" > 0)
);

-- CreateTable
CREATE TABLE "package_inclusions" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "text" VARCHAR(300) NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "package_inclusions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "package_inclusions_position_nonnegative" CHECK ("position" >= 0)
);

CREATE UNIQUE INDEX "packages_name_key" ON "packages"("name");
CREATE UNIQUE INDEX "packages_slug_key" ON "packages"("slug");
CREATE INDEX "packages_status_idx" ON "packages"("status");
CREATE INDEX "packages_type_status_idx" ON "packages"("type", "status");
CREATE INDEX "package_accommodation_requirements_accommodation_type_id_idx" ON "package_accommodation_requirements"("accommodation_type_id");
CREATE UNIQUE INDEX "package_inclusions_package_id_position_key" ON "package_inclusions"("package_id", "position");
CREATE INDEX "package_inclusions_package_id_idx" ON "package_inclusions"("package_id");

ALTER TABLE "package_accommodation_requirements" ADD CONSTRAINT "package_accommodation_requirements_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "package_accommodation_requirements" ADD CONSTRAINT "package_accommodation_requirements_accommodation_type_id_fkey" FOREIGN KEY ("accommodation_type_id") REFERENCES "accommodation_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "package_inclusions" ADD CONSTRAINT "package_inclusions_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
