# Frontend Integration Guide — Walk-ins, Housekeeping and HRIS

This guide covers staff walk-in bookings, housekeeping operations, and
human resources information system (HRIS) workflows. Swagger at
`<backend-base-url>/api/v1/docs` defines the generated request and response
schemas; this guide describes the workflow rules the frontend must preserve.

Use the configured backend base URL and API prefix (`/api/v1` by default). Dates
use `YYYY-MM-DD`, and clock values use `HH:mm` in `Asia/Manila`. Send only
fields documented by Swagger, and handle validation, authentication,
permission, conflict, and throttling responses explicitly.

## Booking-safe physical unit deactivation

The backend now exposes read-only deactivation preview and atomic approved
reassignment/deactivation routes. See [the API contract and modal integration
steps](./unit-deactivation.md). The Admin Dashboard must implement this workflow;
direct status PATCH cannot deactivate a unit with live assignments or occupancy.
## Walk-in bookings

Create fully paid walk-ins with `POST /api/v1/reservations/walk-ins`.
Require both `reservations:create` and `payments:create` for the staff control.
This route returns a staff reservation with `bookingType: WALK_IN` and
`status: CONFIRMED`; it does not check guests in or register occupants.

Use multipart form data with the following fields:

| Field | Requirement |
| --- | --- |
| `packageId` | Active package UUID; day tours and overnight are supported |
| `startDate` | Today's `YYYY-MM-DD` in Asia/Manila |
| `endDate` | Required for overnight and later than startDate; omit for day tours |
| `guestCount` | Integer from 1 through 1000, subject to package capacity |
| `firstName`, `lastName`, `phone` | Main guest's name and normalized phone |
| `email` | Optional; omission or an empty value means no email |
| `specialRequests` | Optional, at most 2000 characters |
| `selectedExtras` | Optional JSON array of `{extraId, quantity?}`; defaults to `[]` |
| `quotedTotalAmount` | Total from the existing reservation quote, as a decimal string |
| `amount` | Exact full booking total, as a decimal string such as `1200.00` |
| `method` | `CASH`, `BANK_TRANSFER`, `E_WALLET`, `CARD`, or `OTHER` |
| `externalReference` | Required for every non-cash method; optional for cash |
| `idempotencyKey` | UUID retained for retries of the same submission |
| `file` | One optional non-cash screenshot: JPEG, PNG, or WebP, at most 5 MB |

Use the existing public quote route to show package and extras pricing before
collecting payment. Walk-ins always require full payment regardless of online
downpayment settings. Do not send `paymentOption`. Staff verifies online money
received on the spot; neither a screenshot nor a second approval is required.
Cash screenshots are rejected. Screenshots must be included in the original
submission; there is no subsequent evidence replacement or upload action.

The server rechecks current prices and capacity, including payment-request
holds, under inventory locks. Reservation, assigned units, payment, and optional
evidence metadata are persisted together. Handle `409` conflicts by refreshing
the quote/availability and resolving payment with the guest before resubmitting.
Failed creation does not automatically refund externally received money.
A failed upload returns `502`; invalid image content returns `400`.

Keep the same key and identical fields/file when retrying an uncertain request.
A committed retry returns the existing booking, including after midnight.
Changing a submitted field or screenshot requires a new key; do not use a new
key solely because the response was lost. This avoids duplicate bookings and
ledger payments. Validation happens again for a screenshot sent on a retry.

Read optional evidence with
`GET /api/v1/reservations/walk-ins/:id/payment-evidence`, requiring both
`reservations:read` and `payments:read`. The response is
`{evidence: {url, expiresAt}}` or `{evidence: null}`. URLs expire after five
minutes; fetch another URL when necessary. Permanent storage identifiers are
not returned. The evidence remains attached to the historical payment if that
payment is later voided or refunded.

Reservation detail/list responses include `bookingType` with
`ADVANCE_RESERVATION` or `WALK_IN`; staff lists accept the same `bookingType`
filter independently of lifecycle `status`. Existing bookings are classified
as advance reservations. Public submission cannot create walk-ins.

Reservation contact and guest-profile response email fields can now be `null`.
Guest-profile history also includes each reservation's booking type. Walk-ins
without email create distinct profiles rather than merging customers solely by
phone number. Online booking and public reference/email lookup inputs continue
to require email; a walk-in without email cannot use those public lookup or
occupant-registration routes. Staff must manage its guest list.

After creating the walk-in, use the existing staff occupant registration,
assignment/readiness, and check-in routes. Complete occupants, zero balance,
clean and free units, and the saved arrival window still apply. Creation does
not occupy units or bypass early-arrival restrictions. Additional charges and
rentals continue through their existing workflows.

The walk-in migration was applied to the confirmed deployed database on
2026-10-03. Other environments must apply it before releasing the backend.
Coordinate nullable email, booking-type display/filtering, and multipart
submission with the staff frontend. Frontend implementation is separate work.

## Shared payment evidence

Client booking-payment requests and walk-in payments now store screenshots in
one `PaymentEvidence` model. Client requests own their evidence before approval;
approval links the same record to the newly recorded payment. Rejected and
reconciliation requests retain their evidence without creating a payment.
Walk-in evidence links directly to its immediately recorded payment.

Client submission still requires a screenshot and review. Walk-in online
submission requires a reference and optionally accepts a screenshot. Existing
request/review response `proof: {url, expiresAt}` and walk-in evidence access
responses are unchanged; storage identifiers remain private.

The shared-evidence migration backfills existing request proof metadata and
approved payment links without uploading, deleting, or copying image bytes.
Legacy request proof columns remain as a compatibility projection during
backend rollout. New code writes both representations; a deferred database
trigger fills shared evidence for the previous deployed backend and links it
when that backend approves a request. Shared evidence is the read source in
the updated backend. Retiring compatibility columns requires a later migration
after all deployed application instances use the shared model.

Both `20261003000000_walk_in_bookings` and
`20261003010000_shared_payment_evidence` were applied to the user-confirmed
deployed database on 2026-10-03. Eight existing request proofs were preserved
and backfilled, including one approved payment link. Application deployment
and staff frontend implementation remain separate work.

Development seed fixtures cover both booking types, cash and online walk-ins,
optional email, optional screenshot, extras, occupant registration, and
physical assignments. Fake private-proof metadata intentionally does not
upload screenshots to Cloudinary; those fixture URLs may not display an image.
The fixtures are not suitable for a resort database treated as production.

## Housekeeping and unit readiness

Staff accommodation-unit responses now include `housekeepingStatus` and an
optional `housekeepingTask` summary. The values are:

- `CLEAN`: no open housekeeping task exists.
- `DIRTY`: a pending housekeeping task exists.
- `CLEANING`: a task is in progress.

Housekeeping is separate from the unit catalog `status`. A unit marked
`MAINTENANCE` remains unavailable independently; maintenance does not create a
housekeeping task automatically.

Checkout creates one unassigned turnover task for each released occupied unit.
Authorized staff can also create manual tasks for spills, refreshes, or
re-cleaning. Tasks are not assigned automatically: a linked eligible employee
can claim work, or a manager can assign it to a staff profile.

Housekeeping assignments point to HRIS staff profiles. A staff profile is
eligible when employment is active and has started, and its department is
active with `housekeepingEnabled: true`. A login account is optional. Configure
departments through the HRIS department routes before using assignments; new
departments default to `housekeepingEnabled: false`. HR permissions and staff
profiles do not grant housekeeping permissions.

The staff housekeeping API is:

```http
GET   /api/v1/housekeeping/tasks
GET   /api/v1/housekeeping/tasks/:id
GET   /api/v1/housekeeping/assignees
POST  /api/v1/housekeeping/tasks
POST  /api/v1/housekeeping/tasks/:id/claim
PATCH /api/v1/housekeeping/tasks/:id/assignee
POST  /api/v1/housekeeping/tasks/:id/start
POST  /api/v1/housekeeping/tasks/:id/complete
POST  /api/v1/housekeeping/tasks/:id/cancel
```

Use `housekeeping:read`, `housekeeping:create`, `housekeeping:update`,
`housekeeping:assign`, and `housekeeping:cancel` to gate controls. Task
transitions are `PENDING → IN_PROGRESS → COMPLETED`; open tasks may be
cancelled with a reason. A unit with an open task remains visible in quotes,
holds, and future assignments, but check-in returns the `UNIT_NOT_CLEAN`
blocker until the task is completed or cancelled.

Set or clear an assignment with `PATCH /api/v1/housekeeping/tasks/:id/assignee`:

```json
{ "assignedToStaffId": "bf2af353-2a7a-44d2-8714-926f991c20d1" }
```

Send `{"assignedToStaffId": null}` to clear it. Task responses keep the field
name `assignedTo`, now a minimal staff summary with the staff ID, employee
number, name, department, and job title. `needsReassignment` is true only for
open tasks whose retained assignee is no longer eligible. The field becomes
true after employment ends or the profile's department becomes inactive or
loses housekeeping capability. Reassign or cancel the task before starting or
completing it. Reassignment is permitted for in-progress work and does not
rewrite the recorded action history.

Tasks remain visible across the resort to users with `housekeeping:read`.
Managers can assign or supervise tasks only in departments assigned to them;
reassignment must be within their scope for both the current and proposed
assignee. Managers can cancel unassigned tasks. Admins and superadmins operate
resort-wide. The assigned employee can start and complete their own task; an
authorized manager or administrator can record those actions on their behalf.
User accounts remain the actors in the created, started, completed, cancelled,
and audit history fields. Starting or completing an unassigned task is rejected.

`GET /api/v1/housekeeping/assignees` requires `housekeeping:assign` and accepts
`page`, `limit`, `search`, and `departmentId`. It returns only eligible staff
within the manager's departments (or all departments for admins and
superadmins), with open-task counts, current shift times, and
`availabilityWarnings`. Warnings may include `APPROVED_LEAVE`, `DAY_OFF`,
`NO_CURRENT_SHIFT`, `ABSENT_ATTENDANCE`, or `EXCUSED_ATTENDANCE`. They use the
current server time and Manila date, including overnight shifts. Warnings never
block assignment or claiming. Missing or `PRESENT` attendance is not required;
housekeeping actions do not create or edit attendance. The response omits
contact details and leave reasons.

Task list filters are `assignedToStaffId`, `mine=true`, `unassigned=true`, and
`needsReassignment=true`; use at most one of these assignment filters at a
time. `mine` resolves the authenticated account's linked staff profile. The
former `assignedToUserId` assignment body and query field return `400` and must
be removed from clients.

## Housekeeping materials inventory

The staff application may track two material kinds: `CONSUMABLE` and `LINEN`.
Material quantities and movement quantities are decimal strings with up to
three fractional digits. Each material has a SKU, name, unit of measure,
low-stock threshold, current on-hand quantity, and derived `stockState`:
`IN_STOCK`, `LOW_STOCK`, or `OUT_OF_STOCK`.

Material catalog routes are:

```http
GET   /api/v1/housekeeping/materials
GET   /api/v1/housekeeping/materials/:id
POST  /api/v1/housekeeping/materials
PATCH /api/v1/housekeeping/materials/:id
```

Stock is changed only through immutable batch movements:

```http
GET  /api/v1/housekeeping/material-movements
GET  /api/v1/housekeeping/material-movements/:id
POST /api/v1/housekeeping/material-movements/stock-in
POST /api/v1/housekeeping/material-movements/issue
POST /api/v1/housekeeping/material-movements/return
POST /api/v1/housekeeping/material-movements/adjustment
```

`ISSUE` removes stock for housekeeping use and may include an optional
`housekeepingTaskId`. `RETURN_TO_STOCK` adds unused consumables or clean linens
back to inventory and must reference the original issue movement; its quantity
cannot exceed the remaining unreturned issue quantity. Adjustments require a
reason and are manager-controlled. Completing a housekeeping task never
automatically issues supplies and does not require a material movement.

Use `housekeeping-inventory:read`, `housekeeping-inventory:manage`,
`housekeeping-inventory:stock-in`, `housekeeping-inventory:issue`,
`housekeeping-inventory:return`, and `housekeeping-inventory:adjust` to gate
controls. `SUPERADMIN`, `ADMIN`, and `MANAGER` have full access. The
`HOUSEKEEPING` role can read, issue, and return stock. Front desk has no
housekeeping inventory permission.

Movement creation requires an `idempotencyKey`. Exact retries return the
original movement; reusing a key with different details returns `409 Conflict`.
Insufficient stock, inactive materials, duplicate lines, invalid return
quantities, and negative balances also return conflicts or validation errors.

## Staff and HRIS — October 2026

The backend adds personnel management and employee self-service without payroll.
No salaries, deductions, leave balances/accrual, clock-in devices, document
uploads, or notifications are included. Attendance is entered by managers;
employees request corrections rather than clocking themselves in/out.

### Access and personnel

- New roles: `HR` (personnel/HRIS administration) and `STAFF` (self-service only).
  Existing linked users can use self-service regardless of their system role.
- Default grants: `SUPERADMIN`, `ADMIN`, and `HR` have all seven new permissions.
  `MANAGER` has all except `staff:manage`, scoped to explicitly assigned
  departments. Existing operational grants are preserved.
- Permissions: `staff:read`, `staff:manage`, `hris:read`, `hris:schedule`,
  `hris:attendance`, `hris:leave`, and `hris:approve`.
- HRIS checks the live account, session, role, and permissions on every request.
  Suspension/revocation immediately blocks HRIS access despite an unexpired JWT.
- Personnel writes require `staff:manage` plus an HR/admin/superadmin role.
  Managers receive operational fields; `email`, `phone`, and emergency contact
  fields are omitted from their staff responses. The employee and HR/admins
  receive those fields. Personnel history is HR/admin-only.
- Staff profiles and login accounts are separate. `userId` is optional and
  unique; linking does not create credentials or synchronize names/emails.
  Only a superadmin can link/unlink a superadmin account.

| Route (under `/api/v1`)                                               | Purpose                                                                                            |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `GET /staff`                                                          | Paginated staff directory; `page`, `limit`, `search`, `departmentId`, `status`                     |
| `POST /staff`                                                         | Create a profile without a login account                                                           |
| `GET/PATCH /staff/:id`                                                | Read/update profile; updates require `version` and `reason`                                        |
| `PATCH /staff/:id/user`                                               | Link/unlink with `{userId, version, reason}`; `null` unlinks                                       |
| `POST /staff/:id/employment`                                          | `{status, endDate, version, reason}` employment transition                                         |
| `GET /staff/:id/history`                                              | Immutable personnel revisions                                                                      |
| `GET/POST /hris/departments`, `/hris/job-titles`, `/hris/leave-types` | Configuration lists and creation; departments include `housekeepingEnabled`                        |
| `PATCH /hris/departments/:id`                                         | Replace `{name, active, housekeepingEnabled}`; the flag defaults to `false`                        |
| `PATCH /hris/job-titles/:id`, `/hris/leave-types/:id`                 | Replace `{name, active}`; deactivate rather than delete                                            |
| `GET/PATCH /hris/departments/:id/managers`                            | List assignments; write `{userId, assigned}` for an active MANAGER account                         |
| `GET /hris/user-options`                                              | HR-only paginated account selector; includes role, status and current `staffId`, never credentials |

Create profile example:

```json
{
  "employeeNumber": "MM-001",
  "firstName": "Sample",
  "lastName": "Employee",
  "departmentId": "71095af5-d69a-4791-8f8d-4f1d740a8f18",
  "jobTitleId": "8b6b2216-629e-4898-895e-c594b386af00",
  "employmentType": "REGULAR",
  "startDate": "2026-01-01"
}
```

Employment types are `REGULAR`, `PROBATIONARY`, `CONTRACT`, `SEASONAL`, and
`PART_TIME`. Status is `ACTIVE` or `ENDED`. Ending employment requires an end
date between the start date and today in Manila, suspends the linked account,
and revokes its sessions atomically. The final active superadmin remains
protected. Future duties after the end date are released; attendance after that
end date must be reconciled first. Rehiring clears the end date but leaves the
account suspended until an authorized account administrator reactivates it.
Account reactivation fails while the linked employee remains ended.

Release current/future duties before moving an employee to another department.
All profile writes append a personnel revision; stale versions return `409`.

### Weekly duty rosters

- `GET/POST /hris/shift-templates` and `PATCH /hris/shift-templates/:id` manage
  `{name, startTime, endTime, overnight, active}`. Times use `HH:mm` in Manila.
  Configuration writes are HR/admin-only.
- `GET /hris/rosters?from=YYYY-MM-DD&to=YYYY-MM-DD&departmentId=...` discovers
  departmental weekly rosters, including drafts. `GET /hris/rosters/:id`
  returns a draft; `GET /hris/rosters/:id/history` returns published revisions.
- `POST /hris/rosters` saves the entire draft:
  `{departmentId, weekStart, version, entries}`. Monday is the week start.
  Use `version: 0` for a new roster, otherwise its current version.
- Entries are `{staffId, date, kind: "DAY_OFF"}` or
  `{staffId, date, kind: "SHIFT", startsAt, endsAt, templateId?}`. Supply ISO
  timestamps with an offset; responses normalize timestamps to UTC. An optional
  template ID validates the submitted times against that active template.
- A staff member has at most one entry per Manila date. Shifts last more than
  zero and at most 24 hours, including overnight shifts. Their `date` is the
  Manila starting date. Unscheduled dates are neither day offs nor absences.
- `POST /hris/rosters/:id/publish` accepts `{version, correctionReason?}`.
  Publishing rechecks employment, department, approved leave, and overlaps
  across weeks in one transaction. Draft edits do not change published duties.
  An exact repeat of a successful publication creates no new revision.
- Published shifts with attendance cannot be removed or converted to day offs.
  Changing their times requires `correctionReason`, appends a recalculated
  attendance revision, and cannot be performed for the publisher's own
  attendance. These changes retain the recorded actual times.
- `GET /hris/duties` returns published duties with attendance and
  `attendanceState`: `PENDING`, `INCOMPLETE`, `RECORDED`, or `NOT_REQUIRED`.
  Released duties remain visible for history; do not display them as active
  assignments. Employees never receive draft rosters.

### Attendance and corrections

`POST /hris/duties/:id/attendance` records the first attendance entry:

```json
{
  "outcome": "PRESENT",
  "actualStart": "2026-09-28T08:05:00+08:00",
  "actualEnd": "2026-09-28T17:00:00+08:00",
  "breakMinutes": 60,
  "reason": "Daily attendance record"
}
```

- Outcomes are `PRESENT`, `ABSENT`, or `EXCUSED`. Missing start/end values use
  `null` and make PRESENT attendance incomplete; breaks require both times.
  ABSENT/EXCUSED require null times and zero break minutes.
- Recording requires an active published shift that has started. Future actual
  timestamps, reversed times, excessive breaks, and attendance over 48 hours
  are rejected. No automatic absence is generated from missing attendance.
- Returned integer minute totals include `workedMinutes` (elapsed less actual
  breaks), `lateMinutes`, and `undertimeMinutes`. Differences round down to
  whole minutes, with no configurable grace period or compensation calculation.
- Existing attendance cannot be overwritten directly. Submit
  `POST /hris/attendance/:id/corrections` with `{version, proposal, reason}`.
  `proposal` contains the four attendance fields shown above without `reason`.
- `GET /hris/corrections` lists requests by duty-date range.
  `POST /hris/corrections/:id/review` accepts
  `{decision: "APPROVED" | "REJECTED", reason}`. Approval rechecks the base
  attendance version and appends a revision. Stale corrections return `409`.
- `GET /hris/attendance/:id/history` exposes attendance revisions.
  `GET /hris/corrections/:id/history` exposes immutable request decisions.

### Leave, day offs, and approvals

- `POST /hris/leaves` submits `{staffId, leaveTypeId, from, to, reason}` on behalf
  of an employee. Leave is whole-day, inclusive Manila dates; maximum 366 days.
  Leave-type names are snapshotted, with no entitlement/balance calculation.
- Pending and approved leave requests cannot overlap another such request for
  the same employee. Pending leave does not block roster publication.
- `GET /hris/leaves` lists requests overlapping the requested date range.
  `POST /hris/leaves/:id/review` accepts
  `{decision: "APPROVED" | "REJECTED", reason, releaseDuties?: boolean}`.
- A team manager or HR/admin approves once. Request submitters and the employee
  concerned cannot approve/reject their own request; another approver must act.
- Approved leave conflicts with every shift that intersects the covered Manila
  calendar days, including shifts starting on the previous evening. Approval
  requires `releaseDuties: true` to release conflicting published shifts.
  Recorded attendance must first be corrected to EXCUSED before release.
- Leave approval does not alter a draft. Refresh the roster and remove released
  shifts from its draft before republishing while that leave remains approved.
- `POST /hris/leaves/:id/cancel` with `{reason}` cancels approved leave or
  withdraws pending leave. Pending submissions may be withdrawn by their
  submitter; cancelling approved leave requires another authorized approver.
  Cancellation never restores duties automatically. Republish the intended
  schedule explicitly.
- Leave statuses: `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `WITHDRAWN`.
  `GET /hris/leaves/:id/history` retains all request decisions/reasons.
- Day offs are explicit roster entries. Absences are attendance outcomes for
  scheduled shifts. Approved leave is tracked separately from both.

### Employee self-service and summaries

No operational permission is needed for `/hris/me`; a live session and linked
profile are required. Self-service always resolves the authenticated employee,
regardless of `staffId` or `departmentId` filters supplied by the frontend.

| Route under `/api/v1/hris/me`                         | Purpose                                      |
| ----------------------------------------------------- | -------------------------------------------- |
| `GET /profile`                                        | Own staff profile                            |
| `GET /duties`, `/summary`, `/leaves`, `/corrections`  | Own published schedule, totals, and requests |
| `POST /leaves`                                        | Own leave request; omit `staffId`            |
| `POST /leaves/:id/withdraw`                           | Withdraw own pending leave with `{reason}`   |
| `POST /attendance/:id/corrections`                    | Request correction to own attendance         |
| `GET /attendance/:id/history`                         | Own attendance revisions                     |
| `GET /leaves/:id/history`, `/corrections/:id/history` | Own request history                          |

Duties, rosters, summaries, leave lists, and correction lists require `from`
and `to`, ordered and at most 93 calendar days apart inclusive. Administrative
queries optionally filter by `staffId`/`departmentId`. Rosters are selected by
week overlap; corrections by duty date; leaves by leave-date overlap.

`GET /hris/summary` and `/hris/me/summary` return scheduled/pending/incomplete,
present/absent/excused, day-off and approved leave-day counts plus net worked,
late, and undertime minutes. Leave days are calendar days clipped to the range,
including day offs; they are not leave-balance deductions. Released duties do
not contribute attendance totals.

All POST routes return `201`, GET/PATCH routes return `200`. Handle `400` for
invalid input, `401` for inactive/revoked sessions, `403` for permissions or
self-approval, `404` for missing/out-of-team resources, and `409` for stale
versions and operational conflicts. Swagger includes schemas and success
examples for every HRIS endpoint.

### Rollout and verification

Apply `20261001000000_staff_hris` with `prisma migrate deploy` through an approved
DIRECT_URL. It creates empty HRIS catalogs and records, adds HR/STAFF roles and
additive permission grants, and does not link or backfill existing users.
Existing access tokens may need refresh/login to receive the added grants.
Create departments/titles/types/templates, assign managers, create/link staff,
and publish schedules before entering attendance.

HRIS writes use the existing superadmin lifecycle lock followed by a resort-wide
HRIS advisory lock. PostgreSQL exclusion constraints additionally prevent shift
and approved-leave overlaps; unique constraints protect employee numbers,
user links, and per-date assignments. Revision/request histories reject database
updates/deletes. This favors consistent resort-scale writes over parallel bulk
imports; imports are not included.

Unit and HTTP contract tests use mocked persistence. The full migration chain,
schema drift, concurrent overlaps, rollback, immutable history, and seeded role upgrades were verified in an explicitly approved
disposable PostgreSQL 17 container. Repeat with
`node scripts/verify-hris-database.mjs --isolated --container munimuni-hris-test-...`
against a migrated, labelled test container. No production database changes or
full browser/Prisma-service integration checks are part of this delivery.


## Reference-only lookup (2026-10-03)

Public reservation, occupant, and payment-submission lookup endpoints require only `bookingReference`; booking-payment-request lookup requires only `reference`. Email is no longer required for reads. This supersedes the email requirements in older lookup examples. Reference format validation, throttling, generic not-found responses, and short-lived proof links remain enforced. Keep references private: they grant access to the existing public details and proof history. Occupant replacement and payment-proof upload retain their email fields; the SPA supplies the contact email from the reservation lookup response. Checkout still collects contact email. No migration is required. Deploy frontend and backend together; live deployment has not been verified.
