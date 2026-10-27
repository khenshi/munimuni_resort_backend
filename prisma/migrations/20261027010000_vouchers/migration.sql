BEGIN;

CREATE TYPE "VoucherStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "VoucherDiscountType" AS ENUM ('PERCENTAGE', 'AMOUNT');
CREATE TYPE "VoucherApplicationBasis" AS ENUM ('SUBTOTAL', 'PER_NIGHT');
CREATE TYPE "VoucherChargeScope" AS ENUM ('PACKAGE_ONLY', 'PACKAGE_AND_EXTRAS');

CREATE TABLE "vouchers" (
  "id" UUID NOT NULL,
  "code" VARCHAR(64) NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "status" "VoucherStatus" NOT NULL DEFAULT 'ACTIVE',
  "discount_type" "VoucherDiscountType" NOT NULL,
  "value" DECIMAL(12,2) NOT NULL,
  "application_basis" "VoucherApplicationBasis" NOT NULL,
  "charge_scope" "VoucherChargeScope" NOT NULL,
  "package_type" "PackageType",
  "starts_at" TIMESTAMPTZ(3),
  "ends_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vouchers_code_valid" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9_-]{2,63}$'),
  CONSTRAINT "vouchers_value_valid" CHECK ("value" > 0 AND ("discount_type" <> 'PERCENTAGE' OR "value" <= 100)),
  CONSTRAINT "vouchers_window_valid" CHECK ("starts_at" IS NULL OR "ends_at" IS NULL OR "starts_at" < "ends_at"),
  CONSTRAINT "vouchers_basis_valid" CHECK ("application_basis" <> 'PER_NIGHT' OR "package_type" IS NOT DISTINCT FROM 'OVERNIGHT'::"PackageType")
);
CREATE UNIQUE INDEX "vouchers_code_key" ON "vouchers"("code");
CREATE INDEX "vouchers_status_starts_at_ends_at_idx" ON "vouchers"("status", "starts_at", "ends_at");

CREATE TABLE "voucher_package_targets" (
  "voucher_id" UUID NOT NULL,
  "package_id" UUID NOT NULL,
  CONSTRAINT "voucher_package_targets_pkey" PRIMARY KEY ("voucher_id", "package_id"),
  CONSTRAINT "voucher_package_targets_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "voucher_package_targets_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "voucher_package_targets_package_id_idx" ON "voucher_package_targets"("package_id");

ALTER TABLE "reservations"
  ADD COLUMN "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "voucher_snapshot" JSONB;
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_pricing_totals";
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_pricing_totals" CHECK (
  "package_subtotal" >= 0 AND "entrance_subtotal" >= 0 AND "extras_subtotal" >= 0 AND
  "discount_amount" >= 0 AND "discount_amount" <= "package_subtotal" + "entrance_subtotal" + "extras_subtotal" AND
  "total_amount" = "package_subtotal" + "entrance_subtotal" + "extras_subtotal" - "discount_amount"
);

INSERT INTO "permissions" ("id", "key", "description", "created_at") VALUES
  (gen_random_uuid(), 'vouchers:read', 'View voucher definitions', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'vouchers:create', 'Create booking vouchers', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'vouchers:update', 'Update voucher rules and status', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP FROM "roles" r CROSS JOIN "permissions" p
WHERE r."key" IN ('SUPERADMIN', 'ADMIN', 'MANAGER') AND p."key" IN ('vouchers:read', 'vouchers:create', 'vouchers:update')
ON CONFLICT DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP FROM "roles" r CROSS JOIN "permissions" p
WHERE r."key" = 'FRONT_DESK' AND p."key" = 'vouchers:read'
ON CONFLICT DO NOTHING;

COMMIT;
