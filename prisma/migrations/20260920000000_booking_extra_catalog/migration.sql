-- CreateEnum
CREATE TYPE "BookingExtraStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "BookingExtraPricingMode" AS ENUM ('FLAT', 'PER_GUEST', 'PER_NIGHT', 'PER_QUANTITY');
CREATE TYPE "BookingExtraEffect" AS ENUM ('NONE', 'EARLY_CHECK_IN');

-- CreateTable
CREATE TABLE "booking_extras" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(160) NOT NULL,
    "description" VARCHAR(1000),
    "status" "BookingExtraStatus" NOT NULL DEFAULT 'INACTIVE',
    "applicable_package_types" "PackageType"[] NOT NULL,
    "pricing_mode" "BookingExtraPricingMode" NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "max_quantity" INTEGER,
    "effect" "BookingExtraEffect" NOT NULL DEFAULT 'NONE',
    "early_check_in_time" VARCHAR(5),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "booking_extras_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "booking_extras_name_key" ON "booking_extras"("name");
CREATE UNIQUE INDEX "booking_extras_slug_key" ON "booking_extras"("slug");
CREATE INDEX "booking_extras_status_idx" ON "booking_extras"("status");

ALTER TABLE "booking_extras"
  ADD CONSTRAINT "booking_extras_price_check" CHECK ("price" > 0),
  ADD CONSTRAINT "booking_extras_package_types_check" CHECK (cardinality("applicable_package_types") > 0),
  ADD CONSTRAINT "booking_extras_quantity_check" CHECK (
    ("pricing_mode" = 'PER_QUANTITY' AND "max_quantity" BETWEEN 1 AND 100) OR
    ("pricing_mode" <> 'PER_QUANTITY' AND "max_quantity" IS NULL)
  ),
  ADD CONSTRAINT "booking_extras_effect_check" CHECK (
    ("effect" = 'EARLY_CHECK_IN' AND "applicable_package_types" = ARRAY['OVERNIGHT'::"PackageType"] AND "early_check_in_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') OR
    ("effect" = 'NONE' AND "early_check_in_time" IS NULL)
  );

-- Catalog permissions are provisioned by migration so deployed roles can use
-- the new staff routes without requiring a destructive reseed.
INSERT INTO "permissions" ("id", "key", "description", "created_at") VALUES
  (gen_random_uuid(), 'booking-extras:read', 'View booking extra definitions', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'booking-extras:create', 'Create booking extras', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'booking-extras:update', 'Update booking extras and availability', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r CROSS JOIN "permissions" p
WHERE r."key" IN ('SUPERADMIN', 'ADMIN', 'MANAGER')
  AND p."key" IN ('booking-extras:read', 'booking-extras:create', 'booking-extras:update')
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r CROSS JOIN "permissions" p
WHERE r."key" = 'FRONT_DESK' AND p."key" = 'booking-extras:read'
ON CONFLICT DO NOTHING;

INSERT INTO "booking_extras" ("id", "name", "slug", "description", "status", "applicable_package_types", "pricing_mode", "price", "max_quantity", "effect", "early_check_in_time", "created_at", "updated_at") VALUES
  (gen_random_uuid(), 'Early Check-in', 'early-check-in', 'Arrive from 10:00 instead of the standard overnight check-in time.', 'ACTIVE', ARRAY['OVERNIGHT'::"PackageType"], 'FLAT', 500.00, NULL, 'EARLY_CHECK_IN', '10:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'Corkage', 'corkage', 'Bring outside food or beverages, charged per quantity.', 'ACTIVE', ARRAY['DAY_TOUR'::"PackageType", 'OVERNIGHT'::"PackageType"], 'PER_QUANTITY', 500.00, 10, 'NONE', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;
