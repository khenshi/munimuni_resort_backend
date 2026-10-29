# Current Work

## HRIS Contract Cleanup: Required Leave Reasons and Attendance Simplification

**Status:** Active remaining scope as of 2026-10-29. The major attendance,
correction, leave-approval, authority, request-history, and duty-release work
is archived at
[`docs/plans/archives/2026-10-29-hris-attendance-authority.md`](./archives/2026-10-29-hris-attendance-authority.md).

**Implementation record (2026-10-29):** The leave-type and `extraMinutes`
cleanup is implemented in source, Prisma schema/migration, reset fixtures,
tests, verifier, examples, controllers, and frontend handoff. Prisma generate,
build, lint, formatting, verifier syntax, diff checks, and 67 focused HRIS
tests pass. The HRIS HTTP E2E and full Jest commands exit with code 139 before
reporting results. Docker is unavailable, so the isolated database verifier
has not run. No database reset or configured database mutation was performed.

This plan covers only the decisions made after that implementation:

- Remove leave types from the active leave-request workflow.
- Require a reason on every new leave request.
- Remove `extraMinutes` from attendance persistence and responses.

The deployed database may be reset as the rollout strategy. Therefore this
milestone may completely remove the superseded leave-type and `extraMinutes`
schema instead of preserving legacy rows through a compatibility window. A
database reset is not executed by this plan; it remains a separately authorized
operational action with backup and environment confirmation.

The staff-admin frontend is not changed in this milestone, but its handoff
contract must be updated.

## Locked contract

### Leave requests

New leave requests contain only:

```json
{
  "from": "2026-11-01",
  "to": "2026-11-02",
  "reason": "Medical appointment"
}
```

- `leaveTypeId` is removed from the API and database model.
- `reason` is required and persisted on `StaffLeave`.
- Leave approval does not require a reviewer reason.
- Leave rejection requires a reviewer reason.
- Request-history events always retain a non-null reason. Approval uses the
  server label `Approved` when the reviewer provides no note.
- Existing leave approval, duty release, notification, cancellation, and
  roster-restoration behavior remains unchanged.

### Attendance

- Initial attendance recording has no user-entered reason.
- The server retains `Attendance recorded` for attendance revision and audit
  history.
- Attendance correction requests still require a reason.
- Correction approval does not require a reviewer reason.
- Correction rejection requires a reviewer reason.
- `extraMinutes` is removed from the database, calculations, API responses,
  summaries, examples, tests, and frontend handoff.
- Existing raw times, worked minutes, late minutes, undertime minutes,
  attendance outcomes, statuses, revisions, and version checks remain.

### Reason nullability target

| Field | Database target | Rule |
| --- | --- | --- |
| `AttendanceCorrection.reason` | `NOT NULL` | Required when submitting a correction |
| `AttendanceCorrection.reviewReason` | Nullable | Required only when rejecting |
| `StaffLeave.reason` | `NOT NULL` | Required when submitting leave |
| `StaffLeave.reviewReason` | Nullable | Required only when rejecting; may hold cancellation/withdrawal reason |
| `AttendanceRevision.reason` | `NOT NULL` | Every revision has an audit label |
| `HrisRequestEvent.reason` | `NOT NULL` | Every request-history event has a user or server reason |

## Implementation steps

### 1. Inspect the compatibility boundary

Before editing schema or contracts, locate all source readers and writers of:

- `LeaveType`, `leaveTypeId`, and `leaveTypeName`
- `reasonRequired`
- `extraMinutes`
- `DEFAULT_LEAVE_REQUEST_REASON`
- `DEFAULT_ATTENDANCE_REASON`, `DEFAULT_APPROVED_REASON`, and
  `DEFAULT_WITHDRAWN_REASON`
- leave and correction history endpoints

Inspect source consumers before removing the fields. The reset rollout means
historical database rows do not need a compatibility backfill, but preserve
unrelated worktree edits. Do not add a dependency or change authority behavior
from the archived milestone.

### 2. Simplify DTOs, controllers, and examples

Update `src/hris/dto/hris.dto.ts`, controllers, and Swagger examples together:

- Remove `leaveTypeId` from `LeaveDto`.
- Make leave `reason` required.
- Remove leave-type response fields from active leave responses.
- Remove active leave-type CRUD DTOs, examples, and routes.
- Remove user-entered `reason` from initial `AttendanceDto`; keep the internal
  server label in the service.
- Keep `CorrectionDto.reason` required.
- Keep approval `ReviewDto.reason` optional and require it only for rejection.
- Remove `extraMinutes` from attendance and summary response schemas.

### 3. Update Prisma schema and reset migration

Update `prisma/schema.prisma` and the pending HRIS migration:

- Change `StaffLeave.reason` to non-nullable.
- Remove `StaffAttendance.extraMinutes` and its migration backfill. Do not
  replace it with another derived attendance column.
- Remove `LeaveType.reasonRequired`.
- Remove the `LeaveType` model/table completely.
- Remove `StaffLeave.leaveTypeId`, `StaffLeave.leaveTypeName`, and the
  `StaffLeave.leaveType` relation completely.
- Preserve `AttendanceRevision`, `AttendanceCorrection`, `StaffLeave`, and
  `HrisRequestEvent` history and foreign-key protections.

The schema path is:

```text
reset database → generate fresh schema → verify new contract
```

The reset is destructive and must not be executed until the target environment,
backup position, and explicit operational approval are confirmed.

### 4. Update service behavior

In `src/hris/hris.service.ts` and `src/hris/hris.rules.ts`:

- Remove leave-type lookup and `reasonRequired` validation from `requestLeave`.
- Require and persist the leave request reason directly.
- Remove `DEFAULT_LEAVE_REQUEST_REASON`; new leave requests cannot omit a
  reason.
- Keep `DEFAULT_APPROVED_REASON` for request-history and audit labels, not as a
  replacement for the leave or correction request reason.
- Keep `DEFAULT_ATTENDANCE_REASON` only for revision/audit history, not the
  `StaffAttendance` row.
- Keep withdrawal/cancellation history behavior and its existing reason
  policy.
- Remove `extraMinutes` from `metrics`, attendance serializers, summaries, and
  all service return values.
- Do not alter the archived authority, approval, locking, duty-release, or
  request-history behavior except where required by these contract changes.

### 5. Update tests, verifier, and frontend handoff

Update focused tests and fixtures for:

- Leave requests without `leaveTypeId` and with a required reason.
- Approval with no reviewer reason.
- Rejection without a reason failing validation.
- Initial attendance without a user-entered reason.
- Correction requests retaining their required reason.
- No `extraMinutes` in attendance, duties, summaries, or examples.
- Fresh-schema `NOT NULL` leave reason and absence of the leave-type and
  `extraMinutes` tables/columns.
- Active API absence of leave-type fields/routes.

Update:

- `scripts/verify-hris-database.mjs`
- `docs/frontend-integrations/hris-attendance.md`
- Swagger examples and API contract assertions

The frontend handoff must show the simplified leave request and the reduced
attendance response.

### 6. Verification gates

Run and record results in this plan:

1. `npx prisma generate`
2. Focused HRIS rules/service/access tests
3. `npm run lint`
4. `npm run build`
5. `npm run test:e2e -- --runInBand test/hris.e2e-spec.ts`
6. `npm test -- --runInBand`
7. Isolated PostgreSQL migration/verifier using an explicitly approved
   disposable database container
8. `git diff --check`

Separate unit-test, HTTP, isolated-database, and production evidence. Do not
claim live migration safety, concurrency proof, or frontend/browser
qualification from source tests alone.

## Acceptance criteria

- Active leave requests require only dates and a reason.
- Leave types and `reasonRequired` are absent from the active API contract.
- Leave approval accepts `{ "decision": "APPROVED" }`.
- Leave rejection requires a reason.
- Initial attendance has no user-entered reason requirement.
- Correction requests require a reason; correction approval does not; rejection
  does.
- `extraMinutes` is absent from persistence, calculation, responses, summaries,
  tests, and handoff documentation.
- Existing attendance revisions and request-history events remain attributable.
- `StaffLeave.reason` is `NOT NULL` in the fresh schema.
- The `LeaveType` table/relation and `extraMinutes` column are absent from the
  fresh schema.
- No unrelated authority, duty-release, notification, or request-history
  behavior regresses.
