# Milestone 15 Plan: Check-in, Active Stay, and Check-out

## Status and goal

Owner update, 2026-09-12: implement the
[combined checkout/proof payment prerequisite](./15a-full-payment-and-minute-booking-holds.md)
first. Its four code parts are now approved and committed, ending with
`2fa4089`. Database migration application and live concurrency verification
remain before deployment. The owner decisions below supersede earlier drafts.

Implementation approved, 2026-09-13. Parts 1 and 2 are approved and committed
as `b47f646` and `6ab6626`. Part 3 readiness/actions and cooperating guards are
approved and committed as `f720f38`; Part 4 overdue filtering is approved and committed as `3d4fd01`.
See the [completion record](../completed/15-check-in-active-stay-and-check-out.md). Frontend
integration completion predates these new contracts. No deployment has occurred.

Allow authorized front-desk staff to record arrival, identify guests currently
on site, verify current payment settlement, and record departure while
preserving booking snapshots, payment history, and inventory protection.

## Proposed scope

- Reservation-level check-in and check-out for overnight bookings and day tours.
- Staff arrival/departure queues using existing reservation list filters.
- An active-stay list, including overdue stays and outstanding balances.
- Check-in readiness showing status, dates, occupant registration, verified
  payments, and accommodation assignment problems.
- Transactional lifecycle actions, permissions, safe audit events, Zod DTOs,
  Swagger examples, migrations, and unit/E2E coverage.

Individual occupant arrivals, split group departures, room moves, stay extension,
repricing, extra charges, housekeeping, equipment rentals, notifications,
automatic no-show processing, and public self check-in are deferred. A walk-in
uses the combined checkout/proof request and full-payment staff approval before
check-in. Unpaid public/staff reservation creation routes are retired; no
separate walk-in booking model is needed.

## Proposed lifecycle

Extend the existing reservation status enum:

```text
PENDING -> CONFIRMED | REJECTED | CANCELLED | EXPIRED
CONFIRMED -> CHECKED_IN | CANCELLED
CHECKED_IN -> CHECKED_OUT
CHECKED_OUT, REJECTED, CANCELLED, EXPIRED -> terminal
```

Use dedicated lifecycle actions rather than allowing the generic status route
to bypass readiness checks. No reverse transition or timestamp correction route
is included initially. Checked-in reservations cannot be cancelled or expired.
Repeated check-in while checked in, and repeated check-out while checked out,
return the current result without changing timestamps or duplicating audits.
Check-in after check-out remains invalid.

## Proposed operating rules

### Arrival

- Require `CONFIRMED`; do not silently confirm an unpaid pending booking.
- Recheck the full booking total against current verified net payments because
  refunds/voids may have changed the balance after confirmation.
- Overnight arrival is permitted from `startDate` through the day before
  `endDate`; day-tour arrival must be on `startDate`. Use the resort's
  `Asia/Manila` calendar date, not the server's local timezone.
- Record actual timestamps from the server clock; no client backdating.
- Admin-configurable overnight and day-tour check-in/check-out times are required.
  Defaults are overnight 14:00/12:00 and day tour 08:00/17:00.
  Check-in must be at/after scheduled arrival and strictly before scheduled
  departure. Settings changes apply to new submissions; saved bookings retain times.
- Overnight assignments must exactly satisfy the saved requirements, use active
  units, and have no conflicting active stay. Do not allocate new units as a
  side effect of check-in; staff resolve assignments through the existing API.
- A day tour without saved accommodation requirements needs no assignments.
  A day-tour cottage/package with saved requirements must satisfy those
  requirements; check-in must not ignore its held/booked units.
- Require complete occupants for both package types; full payment is required
  before confirmation by the prerequisite.

### During the stay

- Permit staff payment recording for `CHECKED_IN` reservations using the existing
  ledger and overpayment/idempotency rules. Confirmation logic remains limited
  to pending bookings.
- Public payment-proof submission/review remains limited to its existing
  eligible booking states; remaining on-site payments are recorded by staff.
- Public occupant replacement is limited to pre-arrival `PENDING`/`CONFIRMED`.
  Staff may correct occupants during a stay, but replacements must remain
  complete and within the existing maximum guest count. Terminal states reject edits.
- Freeze unit assignment replacement while checked in. Room changes are prohibited.
- Continue existing refund/void authority and audit behavior. A later financial
  correction must not undo a recorded departure; it can change the balance.
- Preserve staff-only note updates and existing permissions.

### Departure

- Require `CHECKED_IN`. Permit early departure and overdue departure without
  rewriting scheduled dates, price, or policy snapshots.
- Require `balanceDue === 0` using verified, non-voided net
  payments. Pending payment proofs do not count as settlement.
- Record actual departure and release active occupancy atomically. Preserve
  assignment rows and the full ledger for history.
- No automatic late fee, refund, or early-departure price adjustment.
- A unit becomes available for occupancy after departure; this milestone does
  not claim it is cleaned or ready under a housekeeping workflow.

## Inventory and concurrency

The current exclusion constraint protects assignment date ranges only. Retain
that protection and audit every consumer of blocking reservation statuses.

- Add `CHECKED_IN` to scheduled capacity/assignment blocking rules.
- Do not immediately free the original scheduled capacity after early departure;
  keep scheduled assignment blocking through its original end date. Reselling
  unused nights is deferred to a future booking-adjustment policy.
- An active stay occupies its assigned physical units even after its scheduled
  end date. Check-in must reject a unit still occupied by another active stay,
  including reservations whose scheduled ranges do not overlap.
- Use a reservation-owned active occupancy record per assigned overnight unit,
  with a database unique constraint on active unit ownership. Apply the same
  physical protection to saved day-tour cottage requirements. Insert on check-in
  and remove on check-out; historical assignments and lifecycle audits remain.
  Day tours without accommodation requirements use status only.
- Lock reservations, then affected units in deterministic order, using existing
  transaction/advisory-lock conventions. Check-in, check-out, assignment changes,
  occupant replacement, and ledger changes must cooperate with these locks.
- Availability/assignment queries must account for overdue active occupancy.
  Public future availability remains non-binding: actual departure cannot be
  predicted, and arrival always rechecks occupancy transactionally.
- Surface overdue overnight stays and day tours to staff; do not automatically
  check them out, alter prices, or extend booking dates.

Finalize occupancy table naming and query details during implementation design;
the database uniqueness guarantee is a requirement, not an optional UI check.

## Persistence and migration

- Add `CHECKED_IN` and `CHECKED_OUT` enum values.
- Add nullable `checkedInAt`, `checkedOutAt`, `checkedInByUserId`, and
  `checkedOutByUserId` on reservations, with staff relations and date-order
  constraints. Retain existing staff-account deletion conventions.
- Add active overnight-unit occupancy persistence and its uniqueness constraint.
- Add list indexes only where the lifecycle queries justify them.
- Add permission catalog entries and default role assignments in a committed
  migration as well as seed data; do not depend on rerunning a seed in deployment.
- Existing reservations retain their statuses and null lifecycle fields; do not
  infer actual attendance from dates or manufacture historical stays.
- Apply migrations with the existing development/deployment URL conventions.
  No demo seed, data reset, or production migration generation is required.

## Lifecycle API contract

Paths are relative to `/api/v1`. Readiness/check-in/check-out are implemented
in Part 3; existing list status filtering works, and Part 4 adds the overdue list filter.

| Method | Route | Permission | Purpose |
| --- | --- | --- | --- |
| GET | `/reservations/:id/stay-readiness` | `reservations:read` | Current check-in/check-out eligibility and blockers |
| POST | `/reservations/:id/check-in` | `reservations:check-in` | Record arrival |
| POST | `/reservations/:id/check-out` | `reservations:check-out` | Record departure |
| GET | `/reservations` | `reservations:read` | Existing pagination/date filters, extended lifecycle status and overdue filter |

Lifecycle actions need no client-supplied timestamps or amounts. Return the
updated staff reservation shape, including lifecycle timestamps and actor IDs.
Readiness returns stable blocker codes and current registration/payment
summaries; it is advisory and actions rerun all checks under lock.

Use `status=CHECKED_IN` for the active-stay list. The overdue list filter matches readiness: CHECKED_IN with server now
on/after the saved scheduled departure instant (including same-day day tours
after their departure clock). Preserve existing list date-filter
semantics; introduce a new filter only if arrival/departure queues need it.

Extend public reservation status schemas/examples so customers can see the
lifecycle status, but do not expose staff actor IDs, internal blockers, or
unrelated guest information. Return money as decimal strings and actual
timestamps in the existing ISO format.

The foundation grants both new action permissions for Superadmin, Admin, Manager, and Front
Desk. Preserve separate payment and guest-edit permissions: check-in permission
does not authorize ledger or occupant mutations.

Use existing error envelopes: 400 for invalid input, 401/403 for auth/permission,
404 for missing reservations, and 409 for lifecycle/readiness conflicts.
Document safe blocker codes for wrong status/date, incomplete occupants,
insufficient verified payment, invalid assignment, occupied unit, and balance due.

Audit `reservation.checked_in` and `reservation.checked_out` in the same
transaction as state/occupancy changes. Include actor, reservation, transition,
and timestamps; exclude occupant arrays, contact data, payment references,
proof URLs, and request bodies.

## Implementation sequence

1. Resolve owner policy choices and approve this scope.
2. Add lifecycle/occupancy persistence, permission migrations, and DTO contracts.
3. Implement shared readiness and transactional actions within `reservations`,
   keeping controllers thin and avoiding circular module dependencies.
4. Update availability, assignments, occupants, payments, public responses,
   list filters, and status guards for the new lifecycle.
5. Add Swagger examples and unit/E2E coverage, run verification, and publish a
   completed milestone record only after implementation passes.

Do not commit, push, deploy, or apply database migrations without the required
session authorization. Plan approval does not imply authorization for those
operations.

## Acceptance and verification

- Valid overnight/day-tour arrivals and departures work with original snapshots.
- Pending/terminal arrivals, arrival outside allowed dates, incomplete required
  registration, invalid units, and insufficient payments fail without mutation.
- Same-day departures, late overnight arrivals within the booked range, early
  departures, and overdue departures use Manila date boundaries correctly.
- Two concurrent arrivals cannot occupy one unit even for disjoint booking dates.
- Concurrent occupant/payment/assignment changes cannot bypass arrival or
  settlement checks. Transaction rollback leaves no partial occupancy or audits.
- Retries preserve original timestamps and emit one successful transition audit.
- Payment collection works during stays; refunds and voids use existing rules.
- Active and overdue lists are paginated and correctly permission-protected.
- Scheduled capacity remains protected during stays and after early departure;
  overdue physical occupancy prevents conflicting arrival.
- Public contracts accept new statuses without exposing staff-only fields.
- Existing fixtures/reservations survive migration without fabricated history.
- Run `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e` for the
  implemented route changes, plus formatting and Prisma/schema verification.
- Update `PROJECT_STATE.md` and completed/integration documentation to match
  delivered behavior. Architecture/decisions change only for durable new facts.

## Owner decisions

1. Complete occupants are required for all check-ins and throughout active stays.
2. Full verified payment creates a confirmed reservation. Unpaid checkout creates
   no reservation or inventory hold; combined checkout/proof acceptance holds a slot during review.
3. Overnight/day-tour arrival and departure times must be admin-configurable.
4. Room changes during a stay are prohibited.

Combined submission, review holds, full-payment approval, rejection/release,
and legacy creation/settings cutover are implemented. Separate reconciliation
resolution and database rollout remain. No separate unpaid checkout record or
pre-submission countdown exists. Stay-time choices below are finalized.

The remainder of this document is proposed scope for review, including arrival
date restrictions, reservation-level attendance, frozen assignments during a
stay, and retaining scheduled inventory after early departure. No no-show or
manager override policy is assumed.

## Next review boundary: configurable stay times

Milestone 15 Part 1 is approved and committed as `b47f646`.
Keep lifecycle actions and occupancy persistence for subsequent reviewed parts.

Part 1 contract implemented:

- Extend authorized resort settings with `overnightCheckInTime`,
  `overnightCheckOutTime`, `dayTourCheckInTime`, and `dayTourCheckOutTime`.
  Use strict 24-hour `HH:mm` strings in `Asia/Manila`; retain capacity controls.
  Do not restore deposit/window controls.
- Validate day-tour arrival before departure on its service date. Overnight
  departure uses `endDate`, so its clock time may precede arrival's clock time.
- Use existing settings permissions and safe before/after audit events.
- Expose the applicable scheduled arrival/departure to quote, request, and
  reservation responses so customers and staff see the same operating times.
- Snapshot times at combined submission and transfer them unchanged
  at approval, including while staff review spans a settings change. A versioned
  booking snapshot must continue reading existing version 1 requests.
- Do not fabricate actual arrival/departure history for existing bookings.
  The migration initializes existing reservation policy clocks using approved
  defaults; version 1 requests use the same fixed fallback, without consulting
  mutable settings. New version 2 requests require saved clocks.

Owner choices finalized on 2026-09-12:

| Choice | Approved policy |
| --- | --- |
| Default overnight arrival/departure | Approved: 14:00 on startDate / 12:00 on endDate (Asia/Manila) |
| Default day-tour arrival/departure | Approved: 08:00 / 17:00 on startDate (Asia/Manila) |
| Arrival cutoff | Approved: reject before scheduled arrival and on/after scheduled departure; preserve booked-date limits |
| Admin edits and existing bookings | Approved: saved booking/request times remain unchanged |

No early-arrival override, late-arrival exception, overnight operating-hours
blackout, or time-policy migration is assumed without the corresponding policy.
Time-limit choices affect later readiness/actions; Part 1 introduces settings and
scheduled policy contracts without silently implementing attendance.

### Part 1 verification and release

- Migration `20260912003000_stay_time_policy` adds settings clocks and immutable
  reservation clocks with format/day-tour-order checks. Existing reservations get
  fixed approved defaults; attendance, money, dates, and status are unchanged.
  The development seed supplies required reservation clocks; it was not run.
- Settings partial updates row-lock the singleton before reading and validating
  the merged day-tour window. Invalid edits produce 400 before writing/auditing.
- Quote/reservation `schedule` and request `booking.schedule` return clock strings,
  `timezone=Asia/Manila`, and ISO `scheduledCheckInAt`/`scheduledCheckOutAt` instants.
  Day-tour departure uses startDate; overnight uses endDate. Public responses
  continue omitting raw settings snapshots, version, and private provider metadata.
- No lifecycle action, early-arrival override, or occupancy record is introduced
  in Part 1. The approved time limits will be enforced by later readiness/actions.
- Verification passes: lint, formatting, build, Prisma validation, 41 unit suites
  (257 tests), and 21 E2E suites (100 tests). Part 1 is approved and committed as `b47f646`;
  migrations are unapplied and live database verification remains before rollout.

## Part 2: lifecycle/occupancy foundation — approved/committed

- `20260912004000_reservation_lifecycle_states` adds CHECKED_IN/CHECKED_OUT.
  A separate following migration adds constraints after enum additions commit.
- `20260912005000_reservation_lifecycle_foundation` adds actual timestamps and
  check-in/out staff links with Restrict deletion behavior. A state check requires
  arrival metadata for CHECKED_IN, arrival/departure metadata for CHECKED_OUT,
  departure at/after arrival, and null lifecycle fields for all earlier states.
  The paid-null-deadline check now permits both lifecycle states.
- `ReservationUnitOccupancy` / `reservation_unit_occupancies` stores current
  physical-unit ownership with accommodationUnitId as the primary key,
  reservation FK, occupiedAt, and reservationId index. It starts empty. Future
  actions insert/delete occupancy transactionally; assignment/audit history stays.
  The uniqueness guarantee covers physical accommodation units, including any
  day-tour cottage that later actions need to occupy.
- Both action permissions are inserted/granted to Superadmin/Admin/Manager/Front
  Desk in the migration and seed catalog. They do not grant guest or money edits.
- Public reservation `lifecycle` returns nullable checkedInAt/checkedOutAt only;
  staff lifecycle additionally returns nullable checkedInByUserId/checkedOutByUserId.
  Lists and guest-history response schemas accept both new statuses. Generic
  status inputs still exclude them, and active/finished states have no generic
  outgoing transition. Existing assignment guards also reject those states.
- Scheduled capacity includes both new states so check-out will not sell unused
  booked dates prematurely. Physical occupancy/overdue query integration,
  readiness/actions, complete during-stay occupant edits, and checked-in payment
  recording follow in Part 3 before any API can create a lifecycle state.
- No historical status, price, date, payment, or attendance is changed. Existing
  timestamps/actors stay null; no occupancy is inferred from past/future dates.
- Verification: lint, formatting, build, Prisma validation and schema-diff review,
  41 unit suites (264 tests), and 21 E2E suites (102 tests) pass. Tests cover
  lifecycle filtering/serialization, public actor stripping, generic transition
  rejection, cancellation/assignment guards, and scheduled blocking statuses.
  Database persistence is mocked; migrations and live lock/constraint behavior
  are not exercised. Part 2 is approved and committed as `6ab6626`; migrations remain unapplied.

## Part 3: transactional stay actions — approved

- Implemented GET `/:id/stay-readiness`, POST `/:id/check-in`, and POST
  `/:id/check-out` under `/reservations`, with the permissions in the API table.
  Actions return 200 with the staff reservation. Empty/omitted bodies are accepted;
  timestamps, amounts, and unknown keys are rejected. Readiness is advisory.
- Readiness returns reservationId/status/evaluatedAt, saved schedule, overdue,
  occupant/payment summaries, and checkIn/checkOut eligibility plus stable codes:
  WRONG_STATUS, OUTSIDE_BOOKED_DATES, BEFORE_CHECK_IN_TIME, CHECK_IN_WINDOW_ENDED,
  INCOMPLETE_OCCUPANTS, PAYMENT_DUE, INVALID_ASSIGNMENTS, UNIT_OCCUPIED.
  Action 409 responses include blockers in the existing error envelope/Swagger.
- Arrival requires CONFIRMED, booked Manila calendar dates, server time at/after
  scheduled arrival and strictly before departure, complete guests, zero verified
  balance, exact saved unit quantities/types/date ranges, active units, blocking
  assignments, no conflicting assignments/proof holds, and no other active unit
  owner even for disjoint dates. No unit allocation or repricing occurs.
- Actions lock the reservation and sorted unit IDs, row-lock physical units, and
  reread state before final checks. Arrival inserts unit occupancy plus status/
  server timestamp/actor and audit in one transaction; uniqueness conflicts are
  safe UNIT_OCCUPIED responses. Audits omit guest/proof/payment reference data.
- Departure requires CHECKED_IN, complete guests and zero verified balance. It
  permits early/overdue departure, deletes only the reservation's current
  occupancy, and records server timestamp/actor/audit atomically. Scheduled
  blocking assignments and saved dates/prices remain. Arrival/departure retries
  return current details without duplicate audit/occupancy/timestamp changes;
  arrival after departure remains invalid.
- Guest replacement now shares the reservation lock. Active-stay staff corrections
  must preserve exact guest count; public active-stay changes and terminal edits
  are rejected before deletion. Verified on-site payment recording accepts
  CHECKED_IN; public proof eligibility remains pre-arrival. Refund/void behavior
  and authority remain unchanged.
- Unified ledger/proof lock keys with reservation status/assignment/occupant/stay
  mutations. Deploy as a coordinated backend cutover; do not mix old writers using
  separate lock keys with new lifecycle writers. Approval/refund/void/settlement
  checks now cooperate with attendance actions.
- Overdue unit ownership, based on saved scheduled departure, blocks shared
  accommodation capacity beyond saved ranges and excludes units from proof
  submission, approval conversion, auto-confirmation and manual assignments.
  Normal/overlapping scheduled requirements are not double-counted. Future quotes
  remain non-binding and conservatively exclude currently overdue occupied units
  until recorded departure; readiness checks all current owners at actual arrival.
- Verification passes: lint, formatting, build, Prisma validation, 43 unit suites
  (297 tests), and 22 E2E suites (107 tests). Tests exercise boundary clocks,
  settlement/guest/assignment/occupancy failures, simulated serialized retries,
  departure release, shared locks, overdue accounting, guards and Swagger.
  Persistence is mocked; actual database constraints/rollback/concurrency still
  need nonproduction verification before rollout. No Part 3 migration is needed.
- Part 3 is approved and committed as `f720f38`. Part 4 introduces paginated overdue
  filtering and finalizes frontend stay-workflow integration documentation.

## Decision log

### 2026-09-12

- Owner confirmed frontend integration is complete and requested Milestone 15
  definition. Backend implementation has not started.
- Draft follows the existing milestone sequence: stay operations before rentals.
- Owner selected universal guest-list completeness, full-payment confirmation,
  payment-first checkout and proof-review holds, configurable stay times, and no room moves. Payment/reservation
  changes precede stay implementation.

- Owner supplied time defaults: overnight arrival 14:00 and departure 12:00;
  day-tour arrival 08:00 and departure 17:00, all in Asia/Manila.
  Owner approved retaining saved times and enforcing both arrival/departure limits.

### Part 4 — overdue staff queue (approved)

Part 3 is approved and committed as `f720f38`. Part 4 extends the existing
paginated staff list with strict `overdue=true|false`. Both select CHECKED_IN;
conflicting explicit statuses fail validation. Saved Manila departure dates and
clocks determine the database predicate before pagination/count, including
same-day day tours. Other filters and ordering retain their semantics.

The frontend transition guide now describes active, arrival and overdue queues,
action eligibility and coordinated rollout. No migration is needed for Part 4.
Live PostgreSQL constraints and concurrency remain a rollout prerequisite.
