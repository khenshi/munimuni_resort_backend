# Milestone 15: Check-in, Active Stay, and Check-out

## Status

Implementation approved through Part 4 on 2026-09-13. Code is committed in
`b47f646` (saved schedules), `6ab6626` (lifecycle/occupancy foundation),
`f720f38` (readiness and transactional actions), and `3d4fd01` (overdue filtering).
This records code completion, not deployment or live database verification.

The payment-first prerequisite was approved in `86f7491`, `6acd4b8`, `e401252`
and `2fa4089`: checkout and payment proof arrive together; accepted proof holds
inventory during staff review, and verified full payment creates a confirmed
reservation. Unpaid reservation creation is retired. Historical bookings retain
their payment policies and evidence.

## Delivered behavior

- Admin-configurable saved schedules: overnight 14:00 arrival / 12:00 departure
  on start/end dates; day tour 08:00 / 17:00 on its service date, Asia/Manila.
  Settings edits affect new submissions, preserving existing snapshots.
- Reservation-level CHECKED_IN and CHECKED_OUT with server timestamps and staff
  actor metadata. Public responses omit staff actor identifiers.
- Readiness reports status, saved schedule, overdue state, guest completeness,
  payment settlement, assignment validity and physical occupancy blockers.
- Check-in requires a confirmed, settled booking, complete occupants, valid
  assignments and free physical units within the saved arrival/departure window
  and booked dates. Checkout requires an active, settled stay and complete guests;
  early or overdue checkout is permitted without repricing.
- Transactional actions preserve attendance timestamps and audits on retries.
  Arrival acquires unique current unit occupancy; departure removes only that
  occupancy, retaining scheduled assignments and price/policy snapshots.
- Active stays prohibit room changes. Staff guest corrections remain complete;
  public edits after arrival and terminal occupant edits are blocked. On-site
  payment recording is available during active stays.
- Overdue physical occupancy protects availability, proof holds, booking
  approval, assignment and confirmation from conflicting unit use.
- Active and overdue queues use the staff reservation list. Strict
  `overdue=true|false` implies CHECKED_IN; conflicting statuses return 400.
  Saved departure dates/clocks filter both database pagination and total count.

## API and integration

- `GET /reservations/:id/stay-readiness` — `reservations:read`
- `POST /reservations/:id/check-in` — `reservations:check-in`
- `POST /reservations/:id/check-out` — `reservations:check-out`
- `GET /reservations?overdue=true` — `reservations:read`

Action bodies are empty objects; clients cannot supply attendance timestamps.
See the [stay integration guide](../plans/stay-workflow-frontend-transition.md)
and [payment-first guide](../plans/payment-first-frontend-transition.md).
The [approved plan](../plans/15-check-in-active-stay-and-check-out.md) retains
business decisions and implementation history.

## Verification and rollout limits

Final implementation verification passed lint, formatting, build, 43 unit suites
(301 tests), and 22 E2E suites (108 tests). Prisma validation passed during the
schema-bearing parts. Persistence and concurrency tests use mocks.

No migrations or seeds were applied. Before rollout, verify the committed
payment-first and lifecycle migrations in a designated nonproduction database,
including exclusion/ownership checks, transaction rollback, competing arrivals,
proof approval and overdue unit release. Coordinate frontend contracts and the
backend lock change together: financial, guest and lifecycle writers now share
`reservation:<id>` locks; mixed old/new backend writers are unsupported.

## Deferred

Live migration/concurrency validation and deployment; reconciliation resolution
and automatic refunds; equipment rentals; individual guest attendance, split
checkout, room moves, stay extension, repricing, extra charges, housekeeping,
notifications, automatic no-show processing and public self check-in.
