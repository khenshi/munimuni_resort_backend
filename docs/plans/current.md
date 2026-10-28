# Current Work

## Draft: Attendance Workflow Simplification and Authority Hardening

**Status:** Direction approved by owner on 2026-10-28. Implementation not yet started.

### Problem

The current HRIS attendance workflow is safe but asks for a free-text reason on
routine attendance recording and every leave/correction decision. It also uses
one broad `hris:approve` permission for managers, HR, admins, and superadmins,
while department-manager scope is the main organizational boundary. The result
is extra data-entry friction without always adding meaningful audit evidence.

### Proposed target workflow

1. Keep published rosters as the source of truth for duties.
2. Let authorized managers record attendance for staff in their assigned
   departments. HR/admin/superadmin retain resort-wide operational authority.
   Managers cannot record their own attendance. HR/admin/superadmin users may
   record their own attendance if linked to a staff profile. Employees cannot
   clock in.
3. Do not add employee self clock-in for this milestone. Employees use
   self-service to view duties, submit corrections, and request/withdraw leave.
4. Make routine attendance recording reason-free at the API boundary. Preserve
   the append-only revision/audit record with a server-generated label when no
   note is supplied.
5. Require a correction reason because it changes historical attendance.
6. Make approval notes optional when approving a valid request, but require a
   reason when rejecting, cancelling, or overriding one.
7. Keep self-approval forbidden for attendance corrections and leave. Any
   authorized manager assigned to the employee's department may approve team
   requests. HR/admin/superadmin approve manager requests and retain
   resort-wide approval authority.
8. Automatically release overlapping duties in the leave-approval transaction.
   Remove `releaseDuties` from the API; the frontend should show the affected
   duty count before the user confirms approval. Released duties are restored
   only by a later roster publication.
9. Accept actual attendance before/after scheduled times. Track extra minutes
   separately from worked, late, and undertime minutes; extra minutes are not
   automatically approved overtime. Early arrival is allowed as a factual
   attendance time, but attendance cannot be pre-recorded before the shift has
   started.
10. Preserve version checks, overlap constraints, immutable revisions, and
   transactional approval. These are safety controls, not workflow friction.

### Reason policy proposal

| Action | User reason | Rule |
| --- | --- | --- |
| Initial attendance record | Optional | Default audit label when omitted |
| Attendance correction request | Required | Explains historical change |
| Correction approval | Optional | Default `Approved` audit label |
| Correction rejection | Required | Explains denial |
| Leave request | Optional by default | Required only when the selected leave type requires it |
| Leave approval | Optional | Default `Approved` audit label |
| Leave rejection | Required | Explains denial |
| Employee leave withdrawal | Optional | Routine self-service withdrawal |
| Staff/admin cancellation of leave | Required | Administrative override |
| Roster correction affecting attendance | Required | Explains schedule-history change |

Leave types will gain a `reasonRequired` policy flag, defaulting to `false`.
Normal vacation/personal leave does not require an explanation. Special or
exception leave types such as sick, emergency, medical, or other/unpaid leave
should be configured with `reasonRequired=true`. The leave request stores a
nullable explanation when the selected type does not require one; internal
request events still receive a server-generated label when no user reason is
provided.

### Authority model to confirm

- **STAFF:** read own duties/attendance; request attendance corrections; request
  and withdraw own leave; no direct attendance recording or approval.
- **MANAGER:** read and act within assigned departments; record attendance for
  team members but not themselves; request corrections or leave on behalf of
  staff; approve team leave/corrections; never approve own requests.
- **HR:** resort-wide HRIS administration, attendance, and approvals. HR is an
  approver for manager requests and may record their own attendance.
- **ADMIN/SUPERADMIN:** retain current resort-wide operational authority,
  approve manager requests, and may record their own attendance. Self-approval
  remains prohibited for leave and corrections.

### Edge cases to resolve before implementation

1. Attendance-period lock/finalization is deferred with payroll; this milestone
   will not add a payroll cutoff.

### Implementation slices after decisions

1. Update DTOs and service defaults for conditional/optional reasons without
   weakening audit history; add nullable leave explanations and the
   leave-type `reasonRequired` flag.
2. Enforce the selected role hierarchy and manager self-attendance block.
3. Remove `releaseDuties`; automatically release overlapping duties during
   leave approval and retain permanent release until a new roster publication.
4. Add separate extra-minute calculation/storage/reporting while preserving
   late, undertime, and worked-minute semantics; do not label extra minutes as
   approved overtime. The initial calculation is:
   `extraMinutes = earlyMinutes + postShiftMinutes`, where early minutes are
   before scheduled start and post-shift minutes are after scheduled end.
   Keep the existing guard against implausible attendance durations.
5. Add only the missing invariants: one open correction per attendance and the
   confirmed self-attendance boundary.
6. Update Swagger examples, frontend handoff documentation, unit tests, HTTP
   tests, migration checks, and isolated database checks.

### Non-goals

No biometric/kiosk clocking, payroll, overtime calculation, leave balances,
holiday calendar, shift swaps, notifications redesign, or unrelated HRIS
refactor is included in this plan.

### Acceptance criteria

- Routine attendance and approvals do not require unnecessary free-text entry.
- Leave types can require explanations selectively.
- Historical changes and administrative overrides remain attributable and
  explainable.
- Employees cannot create attendance records; managers cannot create their own
  attendance records.
- Early arrival is recordable after the shift has started; it is reported as
  extra time and is not automatically approved overtime.
- Approval scope matches the confirmed hierarchy and department boundary.
- Leave approval automatically releases overlapping duties transactionally;
  only a later roster publication can restore them.
- Extra attendance minutes are visible separately and are not treated as
  approved overtime.
- Leave approval, duty release, cancellation, and correction behavior are
  explicit, transactional, and covered by route/service/database tests.
- The frontend can complete the common attendance and leave flows with the
  minimum number of screens and fields.
