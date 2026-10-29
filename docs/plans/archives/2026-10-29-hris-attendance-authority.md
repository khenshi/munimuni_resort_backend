# HRIS Attendance Workflow and Authority Hardening — Archived 2026-10-29

## Status

The major attendance, correction, leave-approval, authority, request-history,
and duty-release implementation was completed in source and focused tests. It
is archived because the remaining work was narrowed by later product decisions
and moved to the active plan at [`../current.md`](../current.md).

Database migration execution and HTTP E2E qualification remain pending. No
configured resort database was changed.

## Completed scope

- Role and department boundaries for attendance, corrections, leave requests,
  and approvals.
- Manager self-attendance protection with HR/admin/superadmin exceptions.
- Attendance recording with immutable revisions and versioned corrections.
- Required correction reasons, optional approval notes, and required rejection
  reasons.
- One pending attendance correction per attendance record.
- Transactional leave approval with automatic duty release and notification.
- Leave withdrawal/cancellation rules and roster-publication restoration.
- Admin/superadmin owner auto-approval using the normal validation path.
- Request-history events for leave and attendance-correction timelines.
- Audit labels, Swagger examples, frontend handoff, focused tests, and the
  database verifier.

## Superseded by later decisions

The earlier implementation included two items that are no longer part of the
approved target:

- Leave-type request fields and the `reasonRequired` leave-type policy.
- Stored and returned `extraMinutes` attendance data.

These are not considered final behavior. Their removal is the only active
implementation scope and is tracked in `docs/plans/current.md`.

## Verification record

Passed before the scope was narrowed:

- `npx prisma generate`
- `npm run build`
- `npm run lint`
- formatting and diff checks
- 69 focused HRIS tests
- database-verifier syntax checking

Pending or unavailable:

- Docker-backed migration and isolated database verification
- HTTP HRIS E2E execution
- full Jest execution, which exited with code 139 before reporting results

## Source record

The implementation remains in the HRIS source, Prisma schema/migration,
tests, verifier, and frontend handoff. This archive is historical context;
the active contract is defined by `docs/plans/current.md` and the current
source after the remaining cleanup is implemented.
