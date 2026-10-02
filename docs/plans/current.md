# Current Plan: MuniMuni Resort Management API

**Status:** Testing database reset completed; housekeeping frontend rollout remains pending.

**Last updated:** 2026-10-02

## Testing database reset

The user-authorized configured testing database reset completed on 2026-10-02.
All 58 application tables contain fixtures, enum/HRIS status checks passed, and
16 existing gallery rows were preserved without calling Cloudinary. The
housekeeping login was verified with active staff profile `TEST-2` and four
assigned tasks. See the [implementation record](./archives/testing-database-reset.md)
and [repeatable run instructions](../testing-database-reset.md).

## Current state

Milestone 22 completed the staff-profile housekeeping assignment contract and
its rollout handoff. The implementation record is
[Milestone 22](./archives/22-housekeeping-staff-assignments.md). Previous
completed milestones remain in the [archive index](./archives/README.md).

## Rollout steps

- Coordinate the breaking request, response, filter, and unit-summary change
  with the staff frontend before deployment.
- Deploy migration `20261001010000_housekeeping_staff_assignments` with the
  backend release. No configured resort database was migrated during
  implementation.
- Enable housekeeping on the active departments that can receive tasks and
  confirm managers are assigned to the correct departments. The capability
  defaults to disabled.
- Confirm task users have live housekeeping permissions and sessions. HR
  personnel authority and staff profiles do not grant housekeeping access.
- Use `GET /api/v1/housekeeping/assignees` to select eligible staff; schedule,
  leave, and attendance information is warning-only.
- Frontend implementation and deployment remain separate work.

## Verification

- Lint and build passed.
- 491 unit tests passed across 56 suites; 161 HTTP E2E tests passed across 27
  suites.
- All 37 migrations applied to the explicitly approved disposable PostgreSQL
  17 container. Prisma reported no schema drift.
- Fifteen isolated database checks passed, including the new historical
  assignment backfill, unresolved assignment clearing, task-history
  preservation, concurrent claims, and assignment-versus-employment lock
  ordering.
- No production or configured resort database was changed. Database checks
  used the labelled disposable container and did not exercise the complete
  application service over Prisma.

## Deferred work

Housekeeping frontend implementation, deployment, automatic assignment,
workload balancing, future task scheduling, notifications, payroll, and
attendance automation remain outside the completed backend milestone.
