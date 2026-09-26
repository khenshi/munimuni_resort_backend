# Current Plan: Housekeeping

**Status:** Active. Milestone 19 implements checkout turnover cleaning and
manual housekeeping tasks.

**Last updated:** 2026-09-26

## Goal

Provide staff with auditable housekeeping work for accommodation units. Checkout
creates turnover work automatically; authorized staff may create manual work.
Tasks are unassigned by default and can be claimed or assigned. Dirty and
cleaning units remain bookable and assignable but cannot be checked in until
their open housekeeping work is completed or cancelled.

## Scope and behavior

- Add task sources `CHECKOUT` and `MANUAL`.
- Add statuses `PENDING`, `IN_PROGRESS`, `COMPLETED`, and `CANCELLED`.
- Add priorities `LOW`, `NORMAL`, `HIGH`, and `URGENT`.
- Allow one open task per accommodation unit. A unit is `CLEAN` without open
  work, `DIRTY` with pending work, and `CLEANING` with in-progress work.
- Checkout creates one turnover task per released occupied unit in the same
  transaction. Existing open manual work is associated with the checkout
  obligation instead of duplicated.
- Manual tasks can be created for operational cleaning needs at any time.
- Tasks are never automatically assigned to a named person or team. Staff can
  claim tasks; authorized managers can assign or reassign them.
- Check-in rejects assigned units that are not `CLEAN` with `UNIT_NOT_CLEAN`.
- Quotes, holds, future assignment, and booking availability are not blocked by
  housekeeping state.
- Accommodation `MAINTENANCE` status remains independent and no maintenance
  task is automatically created.

## API and authorization

- Add staff routes under `/api/v1/housekeeping/tasks` for paginated listing,
  detail, manual creation, claim, assignment/reassignment, start, completion,
  and cancellation.
- Add `housekeeping:read`, `housekeeping:create`, `housekeeping:update`,
  `housekeeping:assign`, and `housekeeping:cancel` permissions.
- Seed a `HOUSEKEEPING` role with read/update access. Give full housekeeping
  access to superadmins, admins, and managers; front desk receives read and
  manual-create access.
- Add safe audit events for creation, checkout association, assignment, claim,
  start, completion, and cancellation.
- Add staff accommodation-unit housekeeping status and open-task summary while
  keeping public catalog responses unchanged.

## Data and verification

- Add Prisma models, enums, indexes, foreign keys, and a partial unique index
  for one open task per unit. Existing units require no backfill and are clean
  after migration.
- Use unit/reservation locks so checkout and task transitions are idempotent and
  race-safe.
- Add Zod DTOs, serialization schemas, Swagger examples, unit/service tests,
  permission tests, and route E2E coverage.
- Run `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e`.

## Deferred

Automatic assignment, recurring schedules, supervisor inspection, supply
tracking, photos, notifications, and a maintenance workflow remain outside
this milestone.
