# Milestone 15 Plan: Check-in, Active Stay, and Check-out

## Status and goal

Owner update, 2026-09-12: implement the
[combined checkout/proof payment prerequisite](./15a-full-payment-and-minute-booking-holds.md)
first. The owner decisions below supersede earlier draft recommendations.

Draft scope, 2026-09-12. Frontend integration is complete according to the
project owner. This milestone is being defined; no lifecycle API is implemented
or approved by this document alone.

Allow authorized front-desk staff to record arrival, identify guests currently
on site, collect the remaining reservation balance, and record departure while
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
uses existing staff reservation creation and payment/confirmation before
check-in; no separate walk-in booking model is needed.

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
  Defaults, arrival windows, and existing-booking behavior remain to define.
- Overnight assignments must exactly satisfy the saved requirements, use active
  units, and have no conflicting active stay. Do not allocate new units as a
  side effect of check-in; staff resolve assignments through the existing API.
- Day tours do not require accommodation assignments.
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
- Proposed default: require `balanceDue === 0` using verified, non-voided net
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
  with a database unique constraint on active unit ownership. Insert on check-in
  and remove on check-out; historical assignments and lifecycle audits remain.
  Day tours use reservation status rather than physical-unit occupancy rows.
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

## Proposed API contract

Paths are relative to `/api/v1`; these routes are planned, not available.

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

Use `status=CHECKED_IN` for the active-stay list. Define the overdue filter as
checked-in overnight reservations with local today on/after `endDate`, or day
tours with local today after `startDate`. Preserve existing list date-filter
semantics; introduce a new filter only if arrival/departure queues need it.

Extend public reservation status schemas/examples so customers can see the
lifecycle status, but do not expose staff actor IDs, internal blockers, or
unrelated guest information. Return money as decimal strings and actual
timestamps in the existing ISO format.

Recommend both new action permissions for Superadmin, Admin, Manager, and Front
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

Combined submission, review-hold schema, reconciliation, and legacy rollout
remain to finalize in the payment prerequisite. No separate unpaid checkout
record or pre-submission countdown is planned.
Time defaults, cutoff rules, and settings snapshots remain to define later.

The remainder of this document is proposed scope for review, including arrival
date restrictions, reservation-level attendance, frozen assignments during a
stay, and retaining scheduled inventory after early departure. No no-show or
manager override policy is assumed.

## Decision log

### 2026-09-12

- Owner confirmed frontend integration is complete and requested Milestone 15
  definition. Backend implementation has not started.
- Draft follows the existing milestone sequence: stay operations before rentals.
- Owner selected universal guest-list completeness, full-payment confirmation,
  payment-first checkout and proof-review holds, configurable stay times, and no room moves. Payment/reservation
  changes precede stay implementation.
