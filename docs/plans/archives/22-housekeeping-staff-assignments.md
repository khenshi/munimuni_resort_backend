# Milestone 22: Housekeeping Staff Assignments — 2026-10-01

**Status:** Backend implementation and verification complete. The frontend
cutover and deployment are separate work.

## Delivered

- Added `housekeepingEnabled`, default `false`, to staff departments with
  department-specific HRIS request and response DTOs.
- Replaced user-based housekeeping assignments with staff-profile assignments.
  Eligible employees have active employment that has started and belong to an
  active housekeeping-enabled department; an account link is optional.
- Preserved user accounts as task creators and action actors. Supervisors can
  record start and completion for employees without login accounts.
- Kept resort-wide task visibility under `housekeeping:read`. Managers' task
  assignment, reassignment, supervision, cancellation, and assignee lookup are
  scoped to departments assigned to them. Admins and superadmins remain
  resort-wide.
- Added `GET /api/v1/housekeeping/assignees` with pagination, search,
  department filtering, open-task counts, current shift times, and warning-only
  availability signals for approved leave, day off, no current shift, and
  recorded absent or excused attendance.
- Added task filters `assignedToStaffId`, `mine=true`, `unassigned=true`, and
  `needsReassignment=true`; conflicting assignment filters and removed
  `assignedToUserId` fields return `400`.
- Retained ineligible assignments for history, surfaced `needsReassignment` on
  open tasks, and blocked task start/completion until an eligible employee is
  assigned. In-progress tasks remain reassignable.
- Reused live session, account, role, and permission validation so a suspended
  or revoked account cannot continue housekeeping operations on a still-valid
  access token.
- Replaced the accommodation-unit task summary's user assignment ID with
  `assignedToStaffId`. Checkout continues to create unassigned tasks under the
  existing unit-lock workflow.

## Migration and rollout

- Migration `20261001010000_housekeeping_staff_assignments` adds the department
  flag, backfills every task whose assigned user links to a staff profile,
  clears unmapped assignments, replaces the user foreign key/index with a staff
  foreign key/index, and leaves action actors and task history unchanged.
- Historical assignments are backfilled regardless of current eligibility.
  Current eligibility is derived from staff and department records; employee
  departure or department deactivation does not clear assignments.
- The old user-assignee column and relation are removed from current schema,
  runtime DTOs, and task filters. Frontends must switch the assignment body to
  `{ "assignedToStaffId": "<staff-profile-id>" }` or `null` to clear.
- Before assignment operations resume after deployment, enable housekeeping on
  the appropriate active departments and verify manager-to-department links.
  All departments start disabled for housekeeping.
- Schedule, leave, and attendance data only produce availability warnings.
  Warnings do not block assignment or claiming; housekeeping never writes
  attendance.
- No production or configured resort database was migrated. Frontend
  implementation remains separate.

## Verification

- `npm run lint`, `npm run build`, all 491 unit tests across 56 suites, and all
  161 HTTP E2E tests across 27 suites passed.
- All 37 migrations applied to the explicitly approved disposable PostgreSQL
  17 container. Prisma reported no schema drift.
- Fifteen isolated database checks passed, including execution of the
  assignment migration against representative legacy task rows, linked
  backfill, unmapped clearing, preserved status/action actors, department
  default, concurrent claims, and assignment versus employment change lock
  ordering.
- HTTP and unit tests use mocked persistence. The disposable database checks
  exercise the migration, constraints, and lock contract, not the complete
  application service over Prisma or a browser workflow.

## Deferred

Frontend implementation, deployment, automated assignment, workload balancing,
notifications, task scheduling, and attendance automation remain separate
work.
