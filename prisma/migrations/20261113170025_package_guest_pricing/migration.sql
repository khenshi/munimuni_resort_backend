-- DropForeignKey
ALTER TABLE "booking_changes" DROP CONSTRAINT "booking_change_actor";

-- DropForeignKey
ALTER TABLE "booking_revisions" DROP CONSTRAINT "booking_revision_actor";

-- DropForeignKey
ALTER TABLE "notification_email_deliveries" DROP CONSTRAINT "notification_delivery_reviewer";

-- AlterTable
ALTER TABLE "housekeeping_task_material_requirements" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "housekeeping_task_operations" ALTER COLUMN "id" DROP DEFAULT;

-- RenameForeignKey
ALTER TABLE "accommodation_type_material_standards" RENAME CONSTRAINT "accommodation_type_material_standards_accommodation_type_id_fke" TO "accommodation_type_material_standards_accommodation_type_i_fkey";

-- RenameForeignKey
ALTER TABLE "booking_changes" RENAME CONSTRAINT "booking_change_approver" TO "booking_changes_approved_by_user_id_fkey";

-- RenameForeignKey
ALTER TABLE "reservation_room_material_inspections" RENAME CONSTRAINT "reservation_room_material_inspections_accommodation_unit_id_fke" TO "reservation_room_material_inspections_accommodation_unit_i_fkey";

-- RenameIndex
ALTER INDEX "housekeeping_task_dispositions_housekeeping_task_id_created_at_" RENAME TO "housekeeping_task_dispositions_housekeeping_task_id_created_idx";

-- RenameIndex
ALTER INDEX "reservation_room_material_inspections_inspected_by_user_id_insp" RENAME TO "reservation_room_material_inspections_inspected_by_user_id__idx";

-- RenameIndex
ALTER INDEX "reservation_room_material_inspections_reservation_id_accommodat" RENAME TO "reservation_room_material_inspections_reservation_id_accomm_key";
