# HRIS attendance and leave workflow

This handoff covers the attendance and leave contract for the staff-admin
frontend. The backend remains authoritative for permissions, time calculations,
approval scope, duty release, and request state.

## Attendance

Record an unrecorded published shift at:

```text
POST /api/v1/hris/duties/:dutyId/attendance
```

The request contains `outcome`, nullable `actualStart`/`actualEnd`, and
`breakMinutes`. It does not accept a user-entered `reason`; the backend records
`Attendance recorded` in revision and audit history.

Attendance responses include:

```text
workedMinutes, lateMinutes, undertimeMinutes
```

The server accepts actual times before or after the scheduled shift once the
shift has started, but rejects future attendance and durations over the
existing maximum. Initial attendance does not require a user-entered reason;
the backend retains an internal audit label.

Existing attendance uses the correction route and requires a correction reason:

```text
POST /api/v1/hris/:attendanceId/corrections
POST /api/v1/hris/me/attendance/:attendanceId/corrections
```

Only one correction may be pending for an attendance. Approval applies the
version-checked proposal; rejection requires a reason. Attendance corrections
cannot be cancelled.

## Leave

Leave requests contain only the date range and a required `reason`. Leave types
are not part of the active API.

Leave approval no longer accepts `releaseDuties`. Submit either:

```json
{ "decision": "APPROVED" }
```

or, for rejection:

```json
{ "decision": "REJECTED", "reason": "Explain the rejection" }
```

Approval always releases overlapping unreleased shift duties transactionally.
The frontend may count affected duties from the existing duty read before
confirmation, but must treat the approval response as authoritative because
the backend rechecks employment, attendance, overlap, and concurrency.

Staff withdraw pending own leave at:

```text
POST /api/v1/hris/me/leaves/:leaveId/withdraw
```

The body may be `{}` or include an optional `reason`. Approved leave is not
withdrawable. Administrative cancellation uses:

```text
POST /api/v1/hris/leaves/:leaveId/cancel
```

and requires a reason. Cancellation never restores released duties.

## Authority

| Role | Attendance | Requests | Approval |
| --- | --- | --- | --- |
| STAFF | Read own records; no recording | Own correction/leave; withdraw pending leave | None |
| MANAGER | Assigned departments; not self | Team requests | Assigned department; not own |
| HR | Resort-wide, including own attendance | Operational HRIS | Resort-wide; not own |
| ADMIN/SUPERADMIN | Resort-wide, including own attendance | Operational HRIS | Resort-wide; own leave/correction requests auto-approve |

Admin and superadmin auto-approval applies only when the authenticated user is
the requester and the target is that user's linked staff profile. It still
executes all normal validation, version checks, overlap checks, transactions,
duty release, notifications, and audit/request history.
