-- AlterTable
ALTER TABLE "booking_payment_requests" ADD COLUMN "package_type" "PackageType";
UPDATE "booking_payment_requests" AS request
SET "package_type" = CASE
    WHEN request."booking_snapshot" #>> '{package,type}' IN ('DAY_TOUR', 'OVERNIGHT')
      THEN (request."booking_snapshot" #>> '{package,type}')::"PackageType"
    ELSE package."type"
END
FROM "packages" AS package WHERE package."id" = request."package_id";
ALTER TABLE "booking_payment_requests" ALTER COLUMN "package_type" SET NOT NULL;

-- AlterTable
ALTER TABLE "reservation_unit_assignments" ADD COLUMN     "booking_payment_request_id" UUID,
ALTER COLUMN "reservation_requirement_id" DROP NOT NULL;

-- Both owner kinds use the existing exclusion constraint: review holds cannot
-- overlap booked units, even when application code fails to cooperate.
ALTER TABLE "reservation_unit_assignments"
ADD CONSTRAINT "reservation_unit_assignments_owner_check" CHECK (
    ("reservation_requirement_id" IS NOT NULL AND "booking_payment_request_id" IS NULL)
    OR ("reservation_requirement_id" IS NULL AND "booking_payment_request_id" IS NOT NULL)
);

-- CreateIndex
CREATE UNIQUE INDEX "reservation_unit_assignments_booking_payment_request_id_acc_key" ON "reservation_unit_assignments"("booking_payment_request_id", "accommodation_unit_id");

-- AddForeignKey
ALTER TABLE "reservation_unit_assignments" ADD CONSTRAINT "reservation_unit_assignments_booking_payment_request_id_fkey" FOREIGN KEY ("booking_payment_request_id") REFERENCES "booking_payment_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
