DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "staff_attendance")
     OR EXISTS (SELECT 1 FROM "staff_leaves")
     OR EXISTS (SELECT 1 FROM "leave_types") THEN
    RAISE EXCEPTION 'Database reset required before HRIS contract simplification';
  END IF;
END
$$;

ALTER TABLE "staff_leaves"
DROP CONSTRAINT IF EXISTS "staff_leaves_leaveTypeId_fkey";

ALTER TABLE "staff_leaves"
DROP COLUMN IF EXISTS "leaveTypeId",
DROP COLUMN IF EXISTS "leaveTypeName",
ALTER COLUMN "reason" SET NOT NULL;

DROP TABLE IF EXISTS "leave_types";

ALTER TABLE "staff_attendance"
DROP COLUMN IF EXISTS "extraMinutes";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "attendance_corrections"
    WHERE "status" = 'PENDING'
    GROUP BY "attendanceId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot add one-pending-correction constraint while duplicate pending corrections exist';
  END IF;
END
$$;

CREATE UNIQUE INDEX "attendance_corrections_one_pending_per_attendance"
ON "attendance_corrections" ("attendanceId")
WHERE "status" = 'PENDING';
