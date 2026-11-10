-- Fresh development schema only. The approved reset intentionally discards old data.
-- Refuse accidental application to a populated inventory database.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM housekeeping_material_movements)
     OR EXISTS (SELECT 1 FROM housekeeping_material_holdings)
     OR EXISTS (SELECT 1 FROM housekeeping_task_dispositions) THEN
    RAISE EXCEPTION 'Location inventory requires the explicitly authorized development reset; legacy conversion is not supported';
  END IF;
END $$;

-- AlterEnum
ALTER TYPE "HousekeepingMaterialLocation" ADD VALUE 'STOCKROOM';

-- DropForeignKey
ALTER TABLE "housekeeping_material_movements" DROP CONSTRAINT "housekeeping_material_movements_source_fkey";

-- DropForeignKey
ALTER TABLE "housekeeping_material_movement_lines" DROP CONSTRAINT "housekeeping_material_movement_lines_source_holding_id_fkey";

-- DropForeignKey
ALTER TABLE "housekeeping_material_movement_lines" DROP CONSTRAINT "housekeeping_material_movement_lines_destination_holding_i_fkey";

-- DropForeignKey
ALTER TABLE "housekeeping_material_holdings" DROP CONSTRAINT "housekeeping_material_holdings_material_id_fkey";

-- DropForeignKey
ALTER TABLE "housekeeping_material_holdings" DROP CONSTRAINT "housekeeping_material_holdings_origin_movement_id_fkey";

-- DropForeignKey
ALTER TABLE "housekeeping_material_holdings" DROP CONSTRAINT "housekeeping_material_holdings_accommodation_unit_id_fkey";

-- DropForeignKey
ALTER TABLE "housekeeping_material_holdings" DROP CONSTRAINT "housekeeping_material_holdings_housekeeping_task_id_fkey";

-- DropForeignKey
ALTER TABLE "housekeeping_task_dispositions" DROP CONSTRAINT "housekeeping_task_dispositions_source_holding_id_fkey";

-- DropIndex
DROP INDEX "housekeeping_material_movements_source_idx";

-- DropIndex
DROP INDEX "housekeeping_task_dispositions_source_holding_id_idx";

-- AlterTable
ALTER TABLE "housekeeping_materials" DROP COLUMN "in_use_quantity",
DROP COLUMN "on_hand_quantity";

-- AlterTable
ALTER TABLE "housekeeping_material_movements" DROP COLUMN "source_movement_id";

-- AlterTable
ALTER TABLE "housekeeping_material_movement_lines" DROP COLUMN "destination_holding_id",
DROP COLUMN "source_holding_id",
ADD COLUMN     "destination_location_id" UUID,
ADD COLUMN     "destination_location_snapshot" JSONB,
ADD COLUMN     "source_location_id" UUID,
ADD COLUMN     "source_location_snapshot" JSONB;

-- AlterTable
ALTER TABLE "housekeeping_task_dispositions" DROP COLUMN "source_holding_id",
ADD COLUMN     "movement_id" UUID,
ADD COLUMN     "source_allocation_id" UUID NOT NULL;

-- DropTable
DROP TABLE "housekeeping_material_holdings";

-- CreateTable
CREATE TABLE "housekeeping_inventory_locations" (
    "id" UUID NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "type" "HousekeepingMaterialLocation" NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "accommodation_unit_id" UUID,

    CONSTRAINT "housekeeping_inventory_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "housekeeping_material_balances" (
    "id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,

    CONSTRAINT "housekeeping_material_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "housekeeping_task_material_allocations" (
    "id" UUID NOT NULL,
    "housekeeping_task_id" UUID NOT NULL,
    "material_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,

    CONSTRAINT "housekeeping_task_material_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "housekeeping_inventory_locations_key_key" ON "housekeeping_inventory_locations"("key");

-- CreateIndex
CREATE UNIQUE INDEX "housekeeping_inventory_locations_accommodation_unit_id_key" ON "housekeeping_inventory_locations"("accommodation_unit_id");

-- CreateIndex
CREATE INDEX "housekeeping_material_balances_location_id_quantity_idx" ON "housekeeping_material_balances"("location_id", "quantity");

-- CreateIndex
CREATE UNIQUE INDEX "housekeeping_material_balances_material_id_location_id_key" ON "housekeeping_material_balances"("material_id", "location_id");

-- CreateIndex
CREATE INDEX "housekeeping_task_material_allocations_material_id_location_idx" ON "housekeeping_task_material_allocations"("material_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "housekeeping_task_material_allocations_housekeeping_task_id_key" ON "housekeeping_task_material_allocations"("housekeeping_task_id", "material_id", "location_id");

-- CreateIndex
CREATE INDEX "housekeeping_task_dispositions_source_allocation_id_idx" ON "housekeeping_task_dispositions"("source_allocation_id");

-- AddForeignKey
ALTER TABLE "housekeeping_material_movement_lines" ADD CONSTRAINT "housekeeping_material_movement_lines_source_location_id_fkey" FOREIGN KEY ("source_location_id") REFERENCES "housekeeping_inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_material_movement_lines" ADD CONSTRAINT "housekeeping_material_movement_lines_destination_location__fkey" FOREIGN KEY ("destination_location_id") REFERENCES "housekeeping_inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_inventory_locations" ADD CONSTRAINT "housekeeping_inventory_locations_accommodation_unit_id_fkey" FOREIGN KEY ("accommodation_unit_id") REFERENCES "accommodation_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_material_balances" ADD CONSTRAINT "housekeeping_material_balances_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_material_balances" ADD CONSTRAINT "housekeeping_material_balances_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "housekeeping_inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_task_material_allocations" ADD CONSTRAINT "housekeeping_task_material_allocations_housekeeping_task_i_fkey" FOREIGN KEY ("housekeeping_task_id") REFERENCES "housekeeping_tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_task_material_allocations" ADD CONSTRAINT "housekeeping_task_material_allocations_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "housekeeping_materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_task_material_allocations" ADD CONSTRAINT "housekeeping_task_material_allocations_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "housekeeping_inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_task_dispositions" ADD CONSTRAINT "housekeeping_task_dispositions_source_allocation_id_fkey" FOREIGN KEY ("source_allocation_id") REFERENCES "housekeeping_task_material_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "housekeeping_task_dispositions" ADD CONSTRAINT "housekeeping_task_dispositions_movement_id_fkey" FOREIGN KEY ("movement_id") REFERENCES "housekeeping_material_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Physical balances and outstanding task responsibility cannot be negative.
ALTER TABLE housekeeping_material_balances ADD CONSTRAINT inventory_balance_nonnegative CHECK (quantity >= 0);
ALTER TABLE housekeeping_task_material_allocations ADD CONSTRAINT task_allocation_nonnegative CHECK (quantity >= 0);
ALTER TABLE housekeeping_inventory_locations ADD CONSTRAINT inventory_location_room_identity CHECK (
  (type = 'ROOM' AND accommodation_unit_id IS NOT NULL AND key = 'ROOM:' || accommodation_unit_id::text)
  OR (type <> 'ROOM' AND accommodation_unit_id IS NULL AND key = type::text)
);

-- Corrections must append compensating history, never rewrite prior actions.
CREATE FUNCTION reject_inventory_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Inventory movement and disposition history is immutable';
END $$;
CREATE TRIGGER immutable_inventory_movements BEFORE UPDATE OR DELETE ON housekeeping_material_movements
  FOR EACH ROW EXECUTE FUNCTION reject_inventory_history_mutation();
CREATE TRIGGER immutable_inventory_movement_lines BEFORE UPDATE OR DELETE ON housekeeping_material_movement_lines
  FOR EACH ROW EXECUTE FUNCTION reject_inventory_history_mutation();
CREATE TRIGGER immutable_task_dispositions BEFORE UPDATE OR DELETE ON housekeeping_task_dispositions
  FOR EACH ROW EXECUTE FUNCTION reject_inventory_history_mutation();
