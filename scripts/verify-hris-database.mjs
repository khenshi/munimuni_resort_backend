import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';

// Never reads .env or connects to the configured resort database. The caller
// must create an explicitly approved, disposable PostgreSQL test container.
assert(process.argv.includes('--isolated'), 'Requires --isolated');
const argument = process.argv.indexOf('--container');
const container = process.argv[argument + 1];
assert(
  argument > 0 && /^munimuni-hris-test-[a-z0-9-]+$/.test(container),
  'Requires a dedicated munimuni-hris-test-* container',
);
const label = execFileSync(
  'docker',
  [
    'inspect',
    '--format',
    '{{ index .Config.Labels "codex.hris-test" }}',
    container,
  ],
  { encoding: 'utf8' },
).trim();
assert.equal(label, 'true', 'Container must carry codex.hris-test=true');
const command = [
  'exec',
  '-i',
  container,
  'psql',
  '-X',
  '-U',
  'postgres',
  '-d',
  'hris_test',
  '-v',
  'ON_ERROR_STOP=1',
  '-v',
  'VERBOSITY=verbose',
  '-At',
];
function sql(statement) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', command, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '',
      err = '';
    child.stdout.on('data', (data) => {
      out += String(data);
    });
    child.stderr.on('data', (data) => {
      err += String(data);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(statement);
  });
}
async function success(statement) {
  const result = await sql(statement);
  assert.equal(result.code, 0, result.err);
  return result.out;
}
async function failure(statement, code) {
  const result = await sql(statement);
  assert.notEqual(result.code, 0, 'Expected a database rejection');
  assert.match(result.err, new RegExp(code));
}
const id = Object.fromEntries(
  [
    'department',
    'title',
    'user',
    'user2',
    'staff',
    'staff2',
    'roster',
    'roster2',
    'duty',
    'attendance',
    'history',
    'leaveType',
  ].map((key) => [key, randomUUID()]),
);
const results = [];
const migrations = await success(
  `SELECT count(*) FROM _prisma_migrations WHERE migration_name='20261001000000_staff_hris' AND finished_at IS NOT NULL;`,
);
assert.equal(migrations.trim(), '1', 'Apply the full migration chain first');
const housekeepingMigration = await success(
  `SELECT count(*) FROM _prisma_migrations WHERE migration_name='20261001010000_housekeeping_staff_assignments' AND finished_at IS NOT NULL;`,
);
assert.equal(
  housekeepingMigration.trim(),
  '1',
  'Apply the housekeeping staff-assignment migration first',
);
const housekeepingMigrationSql = await readFile(
  new URL(
    '../prisma/migrations/20261001010000_housekeeping_staff_assignments/migration.sql',
    import.meta.url,
  ),
  'utf8',
);
const housekeepingSchema = `housekeeping_migration_${randomUUID().replaceAll('-', '')}`;
const housekeepingIds = {
  department: randomUUID(),
  inactiveDepartment: randomUUID(),
  activeStaff: randomUUID(),
  activeStaff2: randomUUID(),
  historicalStaff: randomUUID(),
  activeUser: randomUUID(),
  historicalUser: randomUUID(),
  unmappedUser: randomUUID(),
  completedTask: randomUUID(),
  cancelledTask: randomUUID(),
  pendingTask: randomUUID(),
  plainTask: randomUUID(),
};
await success(`
 CREATE SCHEMA "${housekeepingSchema}";
 SET search_path TO "${housekeepingSchema}",public;
 CREATE TABLE staff_departments(id UUID PRIMARY KEY,name VARCHAR(100) UNIQUE,active BOOLEAN NOT NULL DEFAULT true);
 CREATE TABLE users(id UUID PRIMARY KEY);
 CREATE TABLE staff_profiles(id UUID PRIMARY KEY,"userId" UUID UNIQUE,"departmentId" UUID,status VARCHAR(20),"startDate" DATE);
 CREATE TABLE housekeeping_tasks(id UUID PRIMARY KEY,assigned_to_user_id UUID,status VARCHAR(20) NOT NULL,created_at TIMESTAMPTZ NOT NULL,started_by_user_id UUID);
 CREATE INDEX "housekeeping_tasks_assigned_to_user_id_status_idx" ON housekeeping_tasks(assigned_to_user_id,status);
 ALTER TABLE housekeeping_tasks ADD CONSTRAINT "housekeeping_tasks_assigned_to_user_id_fkey" FOREIGN KEY(assigned_to_user_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE;
 INSERT INTO staff_departments(id,name,active) VALUES ('${housekeepingIds.department}','Eligible department',true),('${housekeepingIds.inactiveDepartment}','Historical department',false);
 INSERT INTO users(id) VALUES ('${housekeepingIds.activeUser}'),('${housekeepingIds.historicalUser}'),('${housekeepingIds.unmappedUser}');
 INSERT INTO staff_profiles(id,"userId","departmentId",status,"startDate") VALUES
  ('${housekeepingIds.activeStaff}','${housekeepingIds.activeUser}','${housekeepingIds.department}','ACTIVE','2020-01-01'),
  ('${housekeepingIds.activeStaff2}',NULL,'${housekeepingIds.department}','ACTIVE','2020-01-01'),
  ('${housekeepingIds.historicalStaff}','${housekeepingIds.historicalUser}','${housekeepingIds.inactiveDepartment}','ENDED','2030-01-01');
 INSERT INTO housekeeping_tasks(id,assigned_to_user_id,status,created_at,started_by_user_id) VALUES
  ('${housekeepingIds.completedTask}','${housekeepingIds.activeUser}','COMPLETED','2026-09-26T08:00:00Z','${housekeepingIds.activeUser}'),
  ('${housekeepingIds.cancelledTask}','${housekeepingIds.historicalUser}','CANCELLED','2026-09-26T09:00:00Z','${housekeepingIds.activeUser}'),
  ('${housekeepingIds.pendingTask}','${housekeepingIds.unmappedUser}','PENDING','2026-09-26T10:00:00Z',NULL),
  ('${housekeepingIds.plainTask}',NULL,'PENDING','2026-09-26T11:00:00Z',NULL);
`);
await success(
  `SET search_path TO "${housekeepingSchema}",public;${housekeepingMigrationSql}`,
);
const migratedAssignments = (
  await success(`
   SET search_path TO "${housekeepingSchema}",public;
   SELECT id || ':' || status || ':' || COALESCE(assigned_to_staff_id::text,'null') || ':' || COALESCE(started_by_user_id::text,'null')
   FROM housekeeping_tasks ORDER BY created_at;
  `)
)
  .trim()
  .split('\n')
  .filter((line) => line !== 'SET');
assert.deepEqual(migratedAssignments, [
  `${housekeepingIds.completedTask}:COMPLETED:${housekeepingIds.activeStaff}:${housekeepingIds.activeUser}`,
  `${housekeepingIds.cancelledTask}:CANCELLED:${housekeepingIds.historicalStaff}:${housekeepingIds.activeUser}`,
  `${housekeepingIds.pendingTask}:PENDING:null:null`,
  `${housekeepingIds.plainTask}:PENDING:null:null`,
]);
const legacyColumnCount = await success(`
 SELECT count(*) FROM information_schema.columns
 WHERE table_schema='${housekeepingSchema}' AND table_name='housekeeping_tasks' AND column_name='assigned_to_user_id';
`);
assert.equal(legacyColumnCount.trim(), '0');
const departmentDefault = await success(`
 SELECT "housekeepingEnabled" FROM "${housekeepingSchema}".staff_departments WHERE id='${housekeepingIds.department}';
`);
assert.equal(departmentDefault.trim().split('\n').at(-1), 'f');
results.push(
  'linked historical assignment backfill, unresolved clearing, and actor/status preservation',
);
results.push('housekeeping department capability defaults to disabled');
await success(
  `SET search_path TO "${housekeepingSchema}",public;UPDATE staff_departments SET "housekeepingEnabled"=true WHERE id='${housekeepingIds.department}';`,
);
const competingHousekeepingClaim = (assigneeId) => `
 SET search_path TO "${housekeepingSchema}",public;
 BEGIN;
 SELECT pg_advisory_xact_lock(20260814);
 SELECT pg_advisory_xact_lock(20261001);
 SELECT pg_advisory_xact_lock(hashtextextended('housekeeping-task:${housekeepingIds.pendingTask}',0));
 DO $$ BEGIN
  IF (SELECT assigned_to_staff_id FROM housekeeping_tasks WHERE id='${housekeepingIds.pendingTask}') IS NOT NULL THEN
   RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='already claimed';
  END IF;
  UPDATE housekeeping_tasks SET assigned_to_staff_id='${assigneeId}' WHERE id='${housekeepingIds.pendingTask}';
  PERFORM pg_sleep(0.3);
 END $$;
 COMMIT;
`;
const claimRace = await Promise.all([
  sql(competingHousekeepingClaim(housekeepingIds.activeStaff)),
  sql(competingHousekeepingClaim(housekeepingIds.activeStaff2)),
]);
assert.equal(claimRace.filter((result) => result.code === 0).length, 1);
assert.match(claimRace.find((result) => result.code !== 0).err, /P0001/);
results.push(
  'concurrent task claims serialize under the HRIS and task lock order',
);
const raceTask = randomUUID();
await success(
  `SET search_path TO "${housekeepingSchema}",public;INSERT INTO housekeeping_tasks(id,status,created_at) VALUES ('${raceTask}','PENDING',now());`,
);
const employmentChange = `
 SET search_path TO "${housekeepingSchema}",public;
 BEGIN;
 SELECT pg_advisory_xact_lock(20260814);
 SELECT pg_advisory_xact_lock(20261001);
 UPDATE staff_profiles SET status='ENDED' WHERE id='${housekeepingIds.activeStaff}';
 SELECT pg_sleep(0.3);
 COMMIT;
`;
const assignmentDuringEmploymentChange = `
 SET search_path TO "${housekeepingSchema}",public;
 BEGIN;
 SELECT pg_advisory_xact_lock(20260814);
 SELECT pg_advisory_xact_lock(20261001);
 SELECT pg_advisory_xact_lock(hashtextextended('housekeeping-task:${raceTask}',0));
 DO $$ DECLARE eligible BOOLEAN; BEGIN
  SELECT p.status='ACTIVE' AND p."startDate" <= (CURRENT_TIMESTAMP + interval '8 hours')::date AND d.active AND d."housekeepingEnabled"
  INTO eligible FROM staff_profiles p JOIN staff_departments d ON d.id=p."departmentId" WHERE p.id='${housekeepingIds.activeStaff}';
  IF NOT COALESCE(eligible,false) THEN
   RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='employee is no longer eligible';
  END IF;
  UPDATE housekeeping_tasks SET assigned_to_staff_id='${housekeepingIds.activeStaff}' WHERE id='${raceTask}';
 END $$;
 COMMIT;
`;
const employmentChangePromise = sql(employmentChange);
await new Promise((resolve) => setTimeout(resolve, 50));
const assignmentResult = await sql(assignmentDuringEmploymentChange);
const employmentResult = await employmentChangePromise;
assert.equal(employmentResult.code, 0, employmentResult.err);
const employmentState = (
  await success(
    `SET search_path TO "${housekeepingSchema}",public;SELECT p.status || ':' || COALESCE(t.assigned_to_staff_id::text,'null') FROM staff_profiles p CROSS JOIN housekeeping_tasks t WHERE p.id='${housekeepingIds.activeStaff}' AND t.id='${raceTask}';`,
  )
)
  .trim()
  .split('\n')
  .at(-1);
assert.match(
  employmentState,
  new RegExp(`^ENDED:(null|${housekeepingIds.activeStaff})$`),
);
if (assignmentResult.code !== 0) assert.match(assignmentResult.err, /P0001/);
results.push('assignment and employment changes serialize before task locks');
await success(`
 INSERT INTO staff_departments(id,name) VALUES ('${id.department}','HRIS isolated ${id.department}');
 INSERT INTO staff_job_titles(id,name) VALUES ('${id.title}','HRIS isolated ${id.title}');
 INSERT INTO users(id,email,password_hash,first_name,last_name,status,must_change_password,role_id,created_at,updated_at)
 SELECT '${id.user}','${id.user}@example.invalid','not-a-valid-password-hash','Synthetic','HR','ACTIVE',false,id,now(),now() FROM roles WHERE key='HR';
 INSERT INTO users(id,email,password_hash,first_name,last_name,status,must_change_password,role_id,created_at,updated_at)
 SELECT '${id.user2}','${id.user2}@example.invalid','not-a-valid-password-hash','Synthetic','Staff','ACTIVE',false,id,now(),now() FROM roles WHERE key='STAFF';
 INSERT INTO staff_profiles(id,"employeeNumber","firstName","lastName","departmentId","jobTitleId","employmentType","startDate","userId","updatedAt") VALUES
 ('${id.staff}','${id.staff}','Synthetic','One','${id.department}','${id.title}','REGULAR','2026-01-01','${id.user2}',now()),
 ('${id.staff2}','${id.staff2}','Synthetic','Two','${id.department}','${id.title}','REGULAR','2026-01-01',NULL,now());
 INSERT INTO duty_rosters(id,"departmentId","weekStart",draft) VALUES ('${id.roster}','${id.department}','2026-09-28','[]'),('${id.roster2}','${id.department}','2026-10-05','[]');
 INSERT INTO leave_types(id,name) VALUES ('${id.leaveType}','HRIS isolated ${id.leaveType}');
`);
await failure(
  `UPDATE staff_profiles SET "userId"='${id.user2}' WHERE id='${id.staff2}';`,
  '23505',
);
results.push('unique user connections');
await failure(
  `UPDATE staff_profiles SET status='ENDED',"endDate"=NULL WHERE id='${id.staff}';`,
  '23514',
);
results.push('employment date constraints');
await failure(
  `INSERT INTO staff_duties(id,"staffId","rosterId",date,kind,"startsAt","endsAt") VALUES ('${randomUUID()}','${id.staff}','${id.roster}','2026-09-28','SHIFT','2026-09-28T00:00Z',NULL);`,
  '23514',
);
results.push('non-null ordered shift bounds');
// Concurrent shifts straddle adjacent roster weeks; only one can commit.
const shift = (dutyId, rosterId, date, start, end) =>
  `BEGIN;SELECT pg_advisory_xact_lock(20260814);SELECT pg_advisory_xact_lock(20261001);INSERT INTO staff_duties(id,"staffId","rosterId",date,kind,"startsAt","endsAt") VALUES ('${dutyId}','${id.staff}','${rosterId}','${date}','SHIFT','${start}','${end}');SELECT pg_sleep(0.3);COMMIT;`;
const competing = await Promise.all([
  sql(
    shift(
      id.duty,
      id.roster,
      '2026-10-04',
      '2026-10-04T22:00+08:00',
      '2026-10-05T06:00+08:00',
    ),
  ),
  sql(
    shift(
      randomUUID(),
      id.roster2,
      '2026-10-05',
      '2026-10-05T05:00+08:00',
      '2026-10-05T12:00+08:00',
    ),
  ),
]);
assert.equal(competing.filter((r) => r.code === 0).length, 1);
assert.match(competing.find((r) => r.code !== 0).err, /23P01/);
results.push('concurrent cross-week overlap exclusion');
// Independent stable duty for attendance/revision checks.
const stableDuty = randomUUID();
await success(
  `INSERT INTO staff_duties(id,"staffId","rosterId",date,kind,"startsAt","endsAt") VALUES ('${stableDuty}','${id.staff2}','${id.roster}','2026-09-28','SHIFT','2026-09-28T00:00Z','2026-09-28T09:00Z');INSERT INTO staff_attendance(id,"dutyId",outcome) VALUES ('${id.attendance}','${stableDuty}','ABSENT');INSERT INTO attendance_revisions(id,"attendanceId",version,"actorId",reason,snapshot) VALUES ('${id.history}','${id.attendance}',1,'${id.user}','Synthetic attendance','{}');`,
);
await failure(
  `UPDATE attendance_revisions SET reason='rewritten' WHERE id='${id.history}';`,
  'append-only',
);
await failure(
  `DELETE FROM attendance_revisions WHERE id='${id.history}';`,
  'append-only',
);
results.push('immutable attendance history');
await failure(
  `UPDATE staff_attendance SET "actualStart"='2026-09-28T00:00Z' WHERE id='${id.attendance}';`,
  '23514',
);
results.push('absence/time consistency');
const approvedLeave = () =>
  `BEGIN;SELECT pg_advisory_xact_lock(20260814);SELECT pg_advisory_xact_lock(20261001);INSERT INTO staff_leaves(id,"staffId","leaveTypeId","leaveTypeName","from","to",reason,"requestedBy",status) VALUES ('${randomUUID()}','${id.staff2}','${id.leaveType}','Synthetic','2026-10-10','2026-10-11','Isolated check','${id.user}','APPROVED');SELECT pg_sleep(0.3);COMMIT;`;
const leaveResults = await Promise.all([
  sql(approvedLeave()),
  sql(approvedLeave()),
]);
assert.equal(leaveResults.filter((r) => r.code === 0).length, 1);
assert.match(leaveResults.find((r) => r.code !== 0).err, /23P01/);
results.push('concurrent approved-leave exclusion');
const profileVersion = (
  await success(`SELECT version FROM staff_profiles WHERE id='${id.staff2}';`)
).trim();
await failure(
  `BEGIN;UPDATE staff_profiles SET version=version+1 WHERE id='${id.staff2}';UPDATE staff_profiles SET "userId"='${id.user2}' WHERE id='${id.staff2}';COMMIT;`,
  '23505',
);
assert.equal(
  (
    await success(`SELECT version FROM staff_profiles WHERE id='${id.staff2}';`)
  ).trim(),
  profileVersion,
);
results.push('transaction rollback on duplicate links');
const leaveId = (
  await success(
    `SELECT id FROM staff_leaves WHERE "staffId"='${id.staff2}' AND status='APPROVED';`,
  )
).trim();
const eventId = randomUUID();
await success(
  `INSERT INTO hris_request_events(id,"leaveId","actorId",status,reason) VALUES ('${eventId}','${leaveId}','${id.user}','APPROVED','Synthetic review');`,
);
await failure(
  `DELETE FROM hris_request_events WHERE id='${eventId}';`,
  'append-only',
);
results.push('immutable request decisions');
const staffHistory = randomUUID(),
  rosterHistory = randomUUID();
await success(
  `INSERT INTO staff_history(id,"staffId",version,"actorId",reason,snapshot) VALUES ('${staffHistory}','${id.staff2}',1,'${id.user}','Synthetic profile','{}');INSERT INTO roster_revisions(id,"rosterId",version,"actorId",snapshot) VALUES ('${rosterHistory}','${id.roster}',1,'${id.user}','[]');`,
);
await failure(
  `UPDATE staff_history SET reason='rewritten' WHERE id='${staffHistory}';`,
  'append-only',
);
await failure(
  `DELETE FROM roster_revisions WHERE id='${rosterHistory}';`,
  'append-only',
);
results.push('immutable personnel and roster history');
// Legacy roles are normally created by seed, not the migration chain. Verify
// the upgrade against an independent seeded identity schema inside this same
// approved disposable database, without invoking a credential-bearing seed.
const upgradeSchema = `hris_upgrade_${randomUUID().replaceAll('-', '')}`;
const identitySql = await readFile(
  new URL(
    '../prisma/migrations/20260814000000_identity_foundation/migration.sql',
    import.meta.url,
  ),
  'utf8',
);
const hrisSql = await readFile(
  new URL(
    '../prisma/migrations/20261001000000_staff_hris/migration.sql',
    import.meta.url,
  ),
  'utf8',
);
await success(`CREATE SCHEMA "${upgradeSchema}";SET search_path TO "${upgradeSchema}",public;${identitySql}
 INSERT INTO roles(id,key,name,is_system,updated_at) SELECT gen_random_uuid(),key,key,true,now() FROM unnest(ARRAY['SUPERADMIN','ADMIN','MANAGER','FRONT_DESK','HOUSEKEEPING']) key;
 INSERT INTO permissions(id,key,description) VALUES (gen_random_uuid(),'fixture:existing','Synthetic existing grant');
 INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.key='ADMIN' AND p.key='fixture:existing';
 ${hrisSql}`);
const grants = (
  await success(
    `SET search_path TO "${upgradeSchema}",public;SELECT r.key || ':' || count(*) FROM roles r JOIN role_permissions rp ON rp.role_id=r.id JOIN permissions p ON p.id=rp.permission_id WHERE p.key IN ('staff:read','staff:manage','hris:read','hris:schedule','hris:attendance','hris:leave','hris:approve') GROUP BY r.key ORDER BY r.key;`,
  )
)
  .trim()
  .split('\n')
  .filter((line) => /^[A-Z]+:\d+$/.test(line));
assert.deepEqual(grants, ['ADMIN:7', 'HR:7', 'MANAGER:6', 'SUPERADMIN:7']);
const preserved = (
  await success(
    `SET search_path TO "${upgradeSchema}",public;SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE r.key='ADMIN' AND p.key='fixture:existing';`,
  )
)
  .trim()
  .split('\n')
  .at(-1);
assert.equal(preserved, '1');
results.push('seeded upgrade and additive default role grants');

process.stdout.write(`${JSON.stringify({ passed: results }, null, 2)}\n`);
