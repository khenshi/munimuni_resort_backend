# Milestone 19: Housekeeping

**Status:** Completed. Checkout turnover and manual housekeeping work are
implemented with auditable task transitions and unit readiness integration.

**Completed:** 2026-09-26

## Completion record

- Added checkout-created turnover tasks and manual housekeeping tasks.
- Added claim, assignment, start, completion, and cancellation workflows.
- Added one-open-task-per-unit protection and idempotent checkout association.
- Added `UNIT_NOT_CLEAN` check-in validation while preserving booking and
  assignment visibility for dirty units.
- Kept `MAINTENANCE` independent from housekeeping and did not create
  maintenance tasks automatically.
- Added housekeeping permissions, role seeding, audit events, Zod contracts,
  Swagger examples, frontend integration notes, and route/service coverage.
- Verified with lint, unit tests, build, Swagger generation, E2E tests, Prisma
  validation, and diff checks.

## Final behavior

Checkout creates one unassigned cleaning task per released occupied unit.
Authorized staff can create manual work at any time. Staff may claim work and
managers may assign or reassign it. A pending task makes a unit `DIRTY`; an
in-progress task makes it `CLEANING`; no open task makes it `CLEAN`.

Quotes, holds, future assignments, and booking availability remain unaffected.
Only check-in rejects assigned units with open housekeeping work. No automatic
staff assignment, recurring schedule, inspection workflow, supply tracking,
notifications, or maintenance workflow was included.

## Archived implementation and contract notes

- Prisma migration: `20260926010000_housekeeping`.
- Staff API: `/api/v1/housekeeping/tasks`.
- Staff accommodation responses include derived housekeeping status and an
  open-task summary; public accommodation responses remain unchanged.
- Existing manual and checkout workflows remain compatible and retry-safe.
