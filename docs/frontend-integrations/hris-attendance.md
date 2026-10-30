# HRIS attendance and leave workflow

This handoff covers the attendance and leave contract for the staff-admin
frontend. The backend remains authoritative for permissions, time calculations,
approval scope, duty release, and request state.

## Choose the endpoint by ownership

There is no SUPERADMIN-specific route. Use the `/me` routes for a request about
the authenticated user's own linked staff profile. Use the non-`/me` routes for
an operational action on another staff member or for a review queue action.

| Purpose | Route | Result for an ADMIN/SUPERADMIN's own request |
| --- | --- | --- |
| Record an unrecorded shift | `POST /api/v1/hris/duties/:dutyId/attendance` | Uses the normal attendance route; there is no `/me` variant. |
| Request an attendance correction | `POST /api/v1/hris/me/attendance/:attendanceId/corrections` | `APPROVED` immediately after normal validation. |
| Request leave | `POST /api/v1/hris/me/leaves` | `APPROVED` immediately after normal validation. |
| Review an attendance correction | `POST /api/v1/hris/corrections/:id/review` | Must target another staff member. |
| Review leave | `POST /api/v1/hris/leaves/:id/review` | Must target another staff member. |

The `/me` routes resolve the staff profile from the authenticated account; do
not send another employee's `staffId` or attendance ID through them. A normal
review route cannot be used to approve or reject the authenticated user's own
request and returns `403 Forbidden`.

ADMIN/SUPERADMIN may submit operational requests for another staff member:

- `POST /api/v1/hris/:attendanceId/corrections` for an attendance correction;
- `POST /api/v1/hris/leaves` with `staffId`, `from`, `to`, and `reason` for leave.

Those delegated requests are auto-approved in the same transaction after the
normal validation. The response is `APPROVED`; the frontend must not send the
request to a review queue. Other roles may submit delegated requests where
their permissions and scope allow, but those requests remain `PENDING`.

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
cannot be cancelled. ADMIN/SUPERADMIN self-corrections submitted through the
`/me` route and delegated corrections submitted through the non-`/me` route
return `APPROVED` after validation. Other self-corrections return `PENDING`
and require a different authorized reviewer.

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

An employee withdraws their own pending leave at:

```text
POST /api/v1/hris/me/leaves/:leaveId/withdraw
```

The body may be `{}` or include an optional `reason`. Approved leave is not
withdrawable. ADMIN/SUPERADMIN self-leave submitted through `/me/leaves` and
delegated leave submitted through `/hris/leaves` auto-approves, so it is not
pending for withdrawal. An employee cannot approve or reject their own request
through the review route. Administrative cancellation uses:

```text
POST /api/v1/hris/leaves/:leaveId/cancel
```

and requires a reason. Cancellation never restores released duties.
ADMIN/SUPERADMIN may use this administrative route to cancel their own
approved leave; cancellation is distinct from rejection and still requires a
reason.

## Authority

| Role | Initial attendance | Self-service requests | Review authority |
| --- | --- | --- | --- |
| STAFF | Read own records; no recording permission | Own correction/leave; withdraw pending leave | None |
| MANAGER | Assigned departments; cannot record own attendance | Own or team requests | Assigned department; cannot review own request |
| HR | Resort-wide, including own attendance | Own or operational HRIS requests | Resort-wide; cannot review own request |
| ADMIN/SUPERADMIN | Resort-wide, including own attendance | Own or operational HRIS requests | Resort-wide; own leave/correction requests auto-approve |

Admin and superadmin auto-approval applies when the authenticated user is the
requester, whether the target is that user's linked staff profile or another
staff member. It still executes all normal validation, version checks, overlap
checks, transactions, duty release, notifications, and audit/request history.

For an ADMIN/SUPERADMIN self-request or delegated request, the frontend should
display the returned `APPROVED` status and must not open an approval or
rejection step. For other roles, display `PENDING` and route the request to a
different authorized reviewer. Rejection always requires a reason; approval
may omit one.
