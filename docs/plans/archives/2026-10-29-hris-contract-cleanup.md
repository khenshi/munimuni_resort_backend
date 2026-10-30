# HRIS Contract Cleanup — Archived 2026-10-29

## Status

The approved leave and attendance simplification was implemented and archived.
The active plan is now clear. No database reset or configured database
mutation was performed.

## Final contract

- New leave requests contain only `from`, `to`, and a required `reason`.
- Leave types, `leaveTypeId`, `leaveTypeName`, and `reasonRequired` are removed
  from the active API and Prisma schema.
- Leave approval accepts `{ "decision": "APPROVED" }`; rejection requires a
  reviewer reason.
- Initial attendance has no user-entered reason. The backend records
  `Attendance recorded` in revision and audit history.
- Attendance correction requests require a reason; correction approval does
  not; correction rejection requires a reason.
- `extraMinutes` is removed from persistence, calculations, responses,
  summaries, examples, tests, and frontend documentation.
- `StaffLeave.reason`, `AttendanceCorrection.reason`,
  `AttendanceRevision.reason`, and `HrisRequestEvent.reason` remain required.
  Review reasons remain nullable and are required only by rejection or the
  existing cancellation/withdrawal rules.

## Implementation record

The implementation covers the Prisma schema and reset migration, DTOs,
controllers, service behavior, reset fixtures, Swagger examples, focused
tests, E2E examples, the database verifier, and the frontend handoff.

Commits:

- `2cbdfa8` — `feat(hris): simplify leave and attendance contracts`
- `4d5a042` — `test(hris): cover simplified attendance and leave contracts`
- `d5d6517` — `docs(hris): archive completed workflow plan`

## Verification record

Passed:

- `npx prisma generate`
- `npx prisma validate`
- `npm run build`
- `npm run lint`
- `npm run format:check`
- `node --check scripts/verify-hris-database.mjs`
- `git diff --check`
- 67 focused HRIS tests

Unavailable or incomplete:

- HRIS HTTP E2E and full Jest exit with code 139 before reporting results.
- Docker is unavailable, so the isolated migration/database verifier did not
  run.

## Rollout note

The deployed database may be reset for this rollout, so no compatibility
backfill is required. The cleanup migration guards against populated HRIS rows
and must only be run after the target environment, backup position, and
explicit operational approval are confirmed.
