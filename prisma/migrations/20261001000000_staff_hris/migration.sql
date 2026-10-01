-- CreateTable
CREATE TABLE "staff_departments" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "staff_departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_job_titles" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "staff_job_titles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_managers" (
    "departmentId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "department_managers_pkey" PRIMARY KEY ("departmentId","userId")
);

-- CreateTable
CREATE TABLE "staff_profiles" (
    "id" UUID NOT NULL,
    "employeeNumber" VARCHAR(50) NOT NULL,
    "firstName" VARCHAR(100) NOT NULL,
    "lastName" VARCHAR(100) NOT NULL,
    "email" VARCHAR(320),
    "phone" VARCHAR(50),
    "emergencyContactName" VARCHAR(200),
    "emergencyContactPhone" VARCHAR(50),
    "departmentId" UUID NOT NULL,
    "jobTitleId" UUID NOT NULL,
    "employmentType" VARCHAR(30) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "userId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_history" (
    "id" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_templates" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "startTime" VARCHAR(5) NOT NULL,
    "endTime" VARCHAR(5) NOT NULL,
    "overnight" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "shift_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_rosters" (
    "id" UUID NOT NULL,
    "departmentId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "publishedVersion" INTEGER NOT NULL DEFAULT 0,
    "draft" JSONB NOT NULL,

    CONSTRAINT "duty_rosters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roster_revisions" (
    "id" UUID NOT NULL,
    "rosterId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reason" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roster_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_duties" (
    "id" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "rosterId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "startsAt" TIMESTAMPTZ(3),
    "endsAt" TIMESTAMPTZ(3),
    "released" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "staff_duties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_attendance" (
    "id" UUID NOT NULL,
    "dutyId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "outcome" VARCHAR(20) NOT NULL,
    "actualStart" TIMESTAMPTZ(3),
    "actualEnd" TIMESTAMPTZ(3),
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "workedMinutes" INTEGER NOT NULL DEFAULT 0,
    "lateMinutes" INTEGER NOT NULL DEFAULT 0,
    "undertimeMinutes" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "staff_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_revisions" (
    "id" UUID NOT NULL,
    "attendanceId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_corrections" (
    "id" UUID NOT NULL,
    "attendanceId" UUID NOT NULL,
    "baseVersion" INTEGER NOT NULL,
    "requestedBy" UUID NOT NULL,
    "proposal" JSONB NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "reviewedBy" UUID,
    "reviewReason" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_types" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "leave_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_leaves" (
    "id" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "leaveTypeId" UUID NOT NULL,
    "leaveTypeName" VARCHAR(100) NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "requestedBy" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "reviewedBy" UUID,
    "reviewReason" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hris_request_events" (
    "id" UUID NOT NULL,
    "leaveId" UUID,
    "correctionId" UUID,
    "actorId" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hris_request_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_departments_name_key" ON "staff_departments"("name");

-- CreateIndex
CREATE UNIQUE INDEX "staff_job_titles_name_key" ON "staff_job_titles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_employeeNumber_key" ON "staff_profiles"("employeeNumber");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_userId_key" ON "staff_profiles"("userId");

-- CreateIndex
CREATE INDEX "staff_profiles_departmentId_status_idx" ON "staff_profiles"("departmentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "staff_history_staffId_version_key" ON "staff_history"("staffId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "shift_templates_name_key" ON "shift_templates"("name");

-- CreateIndex
CREATE UNIQUE INDEX "duty_rosters_departmentId_weekStart_key" ON "duty_rosters"("departmentId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "roster_revisions_rosterId_version_key" ON "roster_revisions"("rosterId", "version");

-- CreateIndex
CREATE INDEX "staff_duties_rosterId_idx" ON "staff_duties"("rosterId");

-- CreateIndex
CREATE UNIQUE INDEX "staff_duties_staffId_date_key" ON "staff_duties"("staffId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "staff_attendance_dutyId_key" ON "staff_attendance"("dutyId");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_revisions_attendanceId_version_key" ON "attendance_revisions"("attendanceId", "version");

-- CreateIndex
CREATE INDEX "attendance_corrections_attendanceId_status_idx" ON "attendance_corrections"("attendanceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "leave_types_name_key" ON "leave_types"("name");

-- CreateIndex
CREATE INDEX "staff_leaves_staffId_status_from_to_idx" ON "staff_leaves"("staffId", "status", "from", "to");

-- CreateIndex
CREATE INDEX "hris_request_events_leaveId_createdAt_idx" ON "hris_request_events"("leaveId", "createdAt");

-- CreateIndex
CREATE INDEX "hris_request_events_correctionId_createdAt_idx" ON "hris_request_events"("correctionId", "createdAt");

-- AddForeignKey
ALTER TABLE "department_managers" ADD CONSTRAINT "department_managers_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "staff_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_managers" ADD CONSTRAINT "department_managers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "staff_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_jobTitleId_fkey" FOREIGN KEY ("jobTitleId") REFERENCES "staff_job_titles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_history" ADD CONSTRAINT "staff_history_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_history" ADD CONSTRAINT "staff_history_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_rosters" ADD CONSTRAINT "duty_rosters_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "staff_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roster_revisions" ADD CONSTRAINT "roster_revisions_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roster_revisions" ADD CONSTRAINT "roster_revisions_rosterId_fkey" FOREIGN KEY ("rosterId") REFERENCES "duty_rosters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_duties" ADD CONSTRAINT "staff_duties_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_duties" ADD CONSTRAINT "staff_duties_rosterId_fkey" FOREIGN KEY ("rosterId") REFERENCES "duty_rosters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_dutyId_fkey" FOREIGN KEY ("dutyId") REFERENCES "staff_duties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_revisions" ADD CONSTRAINT "attendance_revisions_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_revisions" ADD CONSTRAINT "attendance_revisions_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "staff_attendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_requestedBy_fkey" FOREIGN KEY ("requestedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "staff_attendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_requestedBy_fkey" FOREIGN KEY ("requestedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_leaves" ADD CONSTRAINT "staff_leaves_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hris_request_events" ADD CONSTRAINT "hris_request_events_leaveId_fkey" FOREIGN KEY ("leaveId") REFERENCES "staff_leaves"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hris_request_events" ADD CONSTRAINT "hris_request_events_correctionId_fkey" FOREIGN KEY ("correctionId") REFERENCES "attendance_corrections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hris_request_events" ADD CONSTRAINT "hris_request_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- New roles and additive permission grants; existing grants are preserved.
INSERT INTO roles (id,key,name,description,is_system,created_at,updated_at) VALUES (gen_random_uuid(),'HR','HR','Resort personnel administration',true,now(),now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO roles (id,key,name,description,is_system,created_at,updated_at) VALUES (gen_random_uuid(),'STAFF','Staff','Linked employee self-service only',true,now(),now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO permissions (id,key,description,created_at) VALUES (gen_random_uuid(),'staff:read','View operational staff profiles',now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_id,created_at) SELECT r.id,p.id,now() FROM roles r CROSS JOIN permissions p WHERE r.key IN ('SUPERADMIN','ADMIN','HR' ,'MANAGER') AND p.key='staff:read' ON CONFLICT DO NOTHING;
INSERT INTO permissions (id,key,description,created_at) VALUES (gen_random_uuid(),'staff:manage','Manage personnel and HRIS configuration',now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_id,created_at) SELECT r.id,p.id,now() FROM roles r CROSS JOIN permissions p WHERE r.key IN ('SUPERADMIN','ADMIN','HR') AND p.key='staff:manage' ON CONFLICT DO NOTHING;
INSERT INTO permissions (id,key,description,created_at) VALUES (gen_random_uuid(),'hris:read','View team rosters attendance and requests',now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_id,created_at) SELECT r.id,p.id,now() FROM roles r CROSS JOIN permissions p WHERE r.key IN ('SUPERADMIN','ADMIN','HR' ,'MANAGER') AND p.key='hris:read' ON CONFLICT DO NOTHING;
INSERT INTO permissions (id,key,description,created_at) VALUES (gen_random_uuid(),'hris:schedule','Draft and publish duty schedules',now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_id,created_at) SELECT r.id,p.id,now() FROM roles r CROSS JOIN permissions p WHERE r.key IN ('SUPERADMIN','ADMIN','HR' ,'MANAGER') AND p.key='hris:schedule' ON CONFLICT DO NOTHING;
INSERT INTO permissions (id,key,description,created_at) VALUES (gen_random_uuid(),'hris:attendance','Record attendance and request corrections',now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_id,created_at) SELECT r.id,p.id,now() FROM roles r CROSS JOIN permissions p WHERE r.key IN ('SUPERADMIN','ADMIN','HR' ,'MANAGER') AND p.key='hris:attendance' ON CONFLICT DO NOTHING;
INSERT INTO permissions (id,key,description,created_at) VALUES (gen_random_uuid(),'hris:leave','Submit leave on behalf of staff',now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_id,created_at) SELECT r.id,p.id,now() FROM roles r CROSS JOIN permissions p WHERE r.key IN ('SUPERADMIN','ADMIN','HR' ,'MANAGER') AND p.key='hris:leave' ON CONFLICT DO NOTHING;
INSERT INTO permissions (id,key,description,created_at) VALUES (gen_random_uuid(),'hris:approve','Approve team leave and attendance corrections',now()) ON CONFLICT (key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_id,created_at) SELECT r.id,p.id,now() FROM roles r CROSS JOIN permissions p WHERE r.key IN ('SUPERADMIN','ADMIN','HR' ,'MANAGER') AND p.key='hris:approve' ON CONFLICT DO NOTHING;

-- Final database protection in addition to transaction/advisory locks.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE staff_profiles ADD CONSTRAINT staff_employment_valid CHECK (status IN ('ACTIVE','ENDED') AND "employmentType" IN ('REGULAR','PROBATIONARY','CONTRACT','SEASONAL','PART_TIME') AND ((status='ACTIVE' AND "endDate" IS NULL) OR (status='ENDED' AND "endDate" IS NOT NULL AND "endDate">="startDate")));
ALTER TABLE staff_duties ADD CONSTRAINT staff_duty_valid CHECK ((kind='DAY_OFF' AND "startsAt" IS NULL AND "endsAt" IS NULL) OR (kind='SHIFT' AND "startsAt" IS NOT NULL AND "endsAt" IS NOT NULL AND "endsAt">"startsAt" AND "endsAt" <= "startsAt" + interval '24 hours'));
ALTER TABLE staff_duties ADD CONSTRAINT staff_duty_overlap EXCLUDE USING gist ("staffId" WITH =, tstzrange("startsAt","endsAt",'[)') WITH &&) WHERE (kind='SHIFT' AND NOT released);
ALTER TABLE duty_rosters ADD CONSTRAINT roster_monday CHECK (extract(isodow FROM "weekStart")=1);
ALTER TABLE staff_attendance ADD CONSTRAINT attendance_values_valid CHECK (outcome IN ('PRESENT','ABSENT','EXCUSED') AND "breakMinutes">=0 AND "workedMinutes">=0 AND "lateMinutes">=0 AND "undertimeMinutes">=0 AND (outcome='PRESENT' OR ("actualStart" IS NULL AND "actualEnd" IS NULL AND "breakMinutes"=0)) AND (("actualStart" IS NOT NULL AND "actualEnd" IS NOT NULL AND "actualEnd">"actualStart" AND "breakMinutes"<=extract(epoch FROM ("actualEnd"-"actualStart"))/60) OR (("actualStart" IS NULL OR "actualEnd" IS NULL) AND "breakMinutes"=0)));
ALTER TABLE staff_leaves ADD CONSTRAINT leave_range_valid CHECK ("to">="from" AND status IN ('PENDING','APPROVED','REJECTED','CANCELLED','WITHDRAWN'));
ALTER TABLE staff_leaves ADD CONSTRAINT staff_leave_overlap EXCLUDE USING gist ("staffId" WITH =, daterange("from","to",'[]') WITH &&) WHERE (status='APPROVED');
ALTER TABLE attendance_corrections ADD CONSTRAINT correction_status_valid CHECK (status IN ('PENDING','APPROVED','REJECTED'));
CREATE FUNCTION hris_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'HRIS revision history is append-only'; END $$;
CREATE TRIGGER staff_history_immutable BEFORE UPDATE OR DELETE ON staff_history FOR EACH ROW EXECUTE FUNCTION hris_history_immutable();
CREATE TRIGGER roster_history_immutable BEFORE UPDATE OR DELETE ON roster_revisions FOR EACH ROW EXECUTE FUNCTION hris_history_immutable();
CREATE TRIGGER attendance_history_immutable BEFORE UPDATE OR DELETE ON attendance_revisions FOR EACH ROW EXECUTE FUNCTION hris_history_immutable();
ALTER TABLE hris_request_events ADD CONSTRAINT hris_event_owner CHECK (("leaveId" IS NULL) <> ("correctionId" IS NULL));
CREATE TRIGGER hris_request_history_immutable BEFORE UPDATE OR DELETE ON hris_request_events FOR EACH ROW EXECUTE FUNCTION hris_history_immutable();
