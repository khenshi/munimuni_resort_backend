-- CreateEnum
CREATE TYPE "EquipmentRentalStatus" AS ENUM ('ISSUED', 'RETURNED');

-- CreateEnum
CREATE TYPE "EquipmentRentalChargeKind" AS ENUM ('INITIAL', 'EXTENSION', 'EXTRA');

-- CreateTable
CREATE TABLE "equipment_rentals" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(32) NOT NULL,
    "reservation_id" UUID NOT NULL,
    "equipment_type_id" UUID NOT NULL,
    "equipment_type_name" VARCHAR(150) NOT NULL,
    "tracking_mode" "EquipmentTrackingMode" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "returned_quantity" INTEGER NOT NULL DEFAULT 0,
    "status" "EquipmentRentalStatus" NOT NULL DEFAULT 'ISSUED',
    "service_date" DATE NOT NULL,
    "opening_time" VARCHAR(5) NOT NULL,
    "cutoff_time" VARCHAR(5) NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "returned_at" TIMESTAMPTZ(3),
    "issued_by_user_id" UUID NOT NULL,
    "returned_by_user_id" UUID,
    "idempotency_key" UUID NOT NULL,
    "idempotency_fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "equipment_rentals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_rental_asset_assignments" (
    "rental_id" UUID NOT NULL,
    "equipment_asset_id" UUID NOT NULL,
    "equipment_type_id" UUID NOT NULL,

    CONSTRAINT "equipment_rental_asset_assignments_pkey" PRIMARY KEY ("rental_id","equipment_asset_id")
);

-- CreateTable
CREATE TABLE "equipment_rental_asset_occupancies" (
    "equipment_asset_id" UUID NOT NULL,
    "rental_id" UUID NOT NULL,
    "occupied_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "equipment_rental_asset_occupancies_pkey" PRIMARY KEY ("equipment_asset_id")
);

-- CreateTable
CREATE TABLE "equipment_rental_charges" (
    "id" UUID NOT NULL,
    "rental_id" UUID NOT NULL,
    "kind" "EquipmentRentalChargeKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "rate_snapshot" JSONB,
    "reason" VARCHAR(500),
    "recorded_by_user_id" UUID NOT NULL,
    "idempotency_key" UUID NOT NULL,
    "idempotency_fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_rental_charges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_rental_payments" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(32) NOT NULL,
    "rental_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "external_reference" VARCHAR(150),
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "recorded_by_user_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ(3),
    "voided_by_user_id" UUID,
    "void_reason" VARCHAR(500),
    "idempotency_key" UUID NOT NULL,
    "idempotency_fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_rental_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rentals_reference_key" ON "equipment_rentals"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rentals_idempotency_key_key" ON "equipment_rentals"("idempotency_key");

-- CreateIndex
CREATE INDEX "equipment_rentals_reservation_id_status_idx" ON "equipment_rentals"("reservation_id", "status");

-- CreateIndex
CREATE INDEX "equipment_rentals_status_due_at_idx" ON "equipment_rentals"("status", "due_at");

-- CreateIndex
CREATE INDEX "equipment_rentals_equipment_type_id_status_idx" ON "equipment_rentals"("equipment_type_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rentals_id_equipment_type_id_key" ON "equipment_rentals"("id", "equipment_type_id");

-- CreateIndex
CREATE INDEX "equipment_rental_asset_assignments_equipment_asset_id_equip_idx" ON "equipment_rental_asset_assignments"("equipment_asset_id", "equipment_type_id");

-- CreateIndex
CREATE INDEX "equipment_rental_asset_assignments_rental_id_equipment_type_idx" ON "equipment_rental_asset_assignments"("rental_id", "equipment_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rental_asset_occupancies_rental_id_equipment_asse_key" ON "equipment_rental_asset_occupancies"("rental_id", "equipment_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rental_charges_idempotency_key_key" ON "equipment_rental_charges"("idempotency_key");

-- CreateIndex
CREATE INDEX "equipment_rental_charges_rental_id_created_at_idx" ON "equipment_rental_charges"("rental_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rental_payments_reference_key" ON "equipment_rental_payments"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_rental_payments_idempotency_key_key" ON "equipment_rental_payments"("idempotency_key");

-- CreateIndex
CREATE INDEX "equipment_rental_payments_rental_id_received_at_idx" ON "equipment_rental_payments"("rental_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_assets_id_equipment_type_id_key" ON "equipment_assets"("id", "equipment_type_id");

-- AddForeignKey
ALTER TABLE "equipment_rentals" ADD CONSTRAINT "equipment_rentals_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rentals" ADD CONSTRAINT "equipment_rentals_equipment_type_id_fkey" FOREIGN KEY ("equipment_type_id") REFERENCES "equipment_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rentals" ADD CONSTRAINT "equipment_rentals_issued_by_user_id_fkey" FOREIGN KEY ("issued_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rentals" ADD CONSTRAINT "equipment_rentals_returned_by_user_id_fkey" FOREIGN KEY ("returned_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rental_asset_assignments" ADD CONSTRAINT "equipment_rental_asset_assignments_rental_id_equipment_typ_fkey" FOREIGN KEY ("rental_id", "equipment_type_id") REFERENCES "equipment_rentals"("id", "equipment_type_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rental_asset_assignments" ADD CONSTRAINT "equipment_rental_asset_assignments_equipment_asset_id_equi_fkey" FOREIGN KEY ("equipment_asset_id", "equipment_type_id") REFERENCES "equipment_assets"("id", "equipment_type_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rental_asset_occupancies" ADD CONSTRAINT "equipment_rental_asset_occupancies_rental_id_equipment_ass_fkey" FOREIGN KEY ("rental_id", "equipment_asset_id") REFERENCES "equipment_rental_asset_assignments"("rental_id", "equipment_asset_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rental_charges" ADD CONSTRAINT "equipment_rental_charges_rental_id_fkey" FOREIGN KEY ("rental_id") REFERENCES "equipment_rentals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rental_charges" ADD CONSTRAINT "equipment_rental_charges_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rental_payments" ADD CONSTRAINT "equipment_rental_payments_rental_id_fkey" FOREIGN KEY ("rental_id") REFERENCES "equipment_rentals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rental_payments" ADD CONSTRAINT "equipment_rental_payments_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_rental_payments" ADD CONSTRAINT "equipment_rental_payments_voided_by_user_id_fkey" FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Saved clocks and attendance are policy records, not mutable catalog joins.
ALTER TABLE "equipment_rentals"
 ADD CONSTRAINT "rental_quantity_check" CHECK ("quantity" > 0 AND "returned_quantity" BETWEEN 0 AND "quantity"),
 ADD CONSTRAINT "rental_clocks_check" CHECK (
 "opening_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
 "cutoff_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "opening_time" < "cutoff_time"),
 ADD CONSTRAINT "rental_times_check" CHECK (
 "issued_at" >= (("service_date" + "opening_time"::time) AT TIME ZONE 'Asia/Manila') AND
 "issued_at" < "due_at" AND
 "due_at" <= (("service_date" + "cutoff_time"::time) AT TIME ZONE 'Asia/Manila')),
 ADD CONSTRAINT "rental_return_check" CHECK (
 ("status" = 'ISSUED' AND "returned_quantity" < "quantity" AND "returned_at" IS NULL AND "returned_by_user_id" IS NULL) OR
 ("status" = 'RETURNED' AND "returned_quantity" = "quantity" AND "returned_at" IS NOT NULL AND
 "returned_by_user_id" IS NOT NULL AND "returned_at" >= "issued_at"));

ALTER TABLE "equipment_rental_charges"
 ADD CONSTRAINT "rental_charge_amount_check" CHECK ("amount" > 0),
 ADD CONSTRAINT "rental_charge_kind_check" CHECK (
 ("kind" = 'EXTRA' AND "reason" IS NOT NULL AND length(btrim("reason")) > 0 AND "rate_snapshot" IS NULL) OR
 ("kind" IN ('INITIAL', 'EXTENSION') AND "reason" IS NULL AND "rate_snapshot" IS NOT NULL AND
 jsonb_typeof("rate_snapshot") = 'object'));
CREATE UNIQUE INDEX "rental_one_initial_charge" ON "equipment_rental_charges" ("rental_id") WHERE "kind" = 'INITIAL';

ALTER TABLE "equipment_rental_payments"
 ADD CONSTRAINT "rental_payment_amount_check" CHECK ("amount" > 0),
 ADD CONSTRAINT "rental_payment_void_check" CHECK (
 ("voided_at" IS NULL AND "voided_by_user_id" IS NULL AND "void_reason" IS NULL) OR
 ("voided_at" IS NOT NULL AND "voided_by_user_id" IS NOT NULL AND "void_reason" IS NOT NULL AND
 length(btrim("void_reason")) > 0 AND "voided_at" >= "created_at"));

INSERT INTO "permissions" ("id", "key", "description", "created_at") VALUES
 (gen_random_uuid(), 'rentals:read', 'View equipment rentals and balances', CURRENT_TIMESTAMP),
 (gen_random_uuid(), 'rentals:issue', 'Issue fully paid equipment rentals', CURRENT_TIMESTAMP),
 (gen_random_uuid(), 'rentals:return', 'Record equipment rental returns', CURRENT_TIMESTAMP),
 (gen_random_uuid(), 'rentals:payments', 'Record equipment rental payments', CURRENT_TIMESTAMP),
 (gen_random_uuid(), 'rentals:charges', 'Assess additional equipment rental charges', CURRENT_TIMESTAMP),
 (gen_random_uuid(), 'rentals:void-payment', 'Void incorrect equipment rental payments', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";
INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT role."id", permission."id", CURRENT_TIMESTAMP
FROM "roles" AS role CROSS JOIN "permissions" AS permission
WHERE (role."key" IN ('SUPERADMIN', 'ADMIN', 'MANAGER') AND permission."key" IN
 ('rentals:read', 'rentals:issue', 'rentals:return', 'rentals:payments', 'rentals:charges', 'rentals:void-payment'))
 OR (role."key" = 'FRONT_DESK' AND permission."key" IN ('rentals:read', 'rentals:issue', 'rentals:return', 'rentals:payments'))
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
