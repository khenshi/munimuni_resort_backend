# Current Plan: Milestone 17 — Booking Extras

**Status:** Implementation and verification complete; awaiting owner approval
to archive Milestone 17 and select the next active plan.
Backend implementation before this milestone is complete through Milestone 16.

**Last updated:** 2026-09-20

## Goal

Add optional, priced extras to the booking flow, beginning with extras such as
early check-in and corkage. Extras must participate in the authoritative quote,
full-payment proof, review, reservation creation, payment balance, and stay
workflow without weakening the existing inventory or financial guarantees.

## Existing foundation

- Public quotes are advisory. Combined checkout/payment-proof submission
  recalculates price and availability transactionally.
- Approved payment requests create fully paid confirmed reservations from an
  immutable booking snapshot.
- Package pricing, inclusions, policies, and stay schedules are preserved on the
  booking. Extras must follow the same historical-snapshot rule.
- Reservation money uses decimal strings at the API boundary and PostgreSQL
  decimals in storage. The existing reservation ledger remains the source of
  truth for settlement.
- Saved check-in/check-out times drive readiness and lifecycle rules in
  `Asia/Manila`. An early-check-in extra therefore changes the saved stay
  schedule as well as the price; it cannot be an unstructured note or fee-only
  line.

## Proposed product rules

These product rules were approved by the owner on 2026-09-20:

- Maintain a reusable extras catalog. An extra has a name, optional public
  description, active/inactive status, package-type applicability, pricing
  rule, and optional operational effect.
- Initial pricing rules are `FLAT`, `PER_GUEST`, `PER_NIGHT`, and
  `PER_QUANTITY`. Every calculated amount is a nonnegative decimal and is
  returned as a two-decimal string. Quantity is a positive whole number and is
  accepted only where the catalog item permits it.
- A booking may select only active extras applicable to its package type.
  Duplicate selections are rejected; the server never accepts a client-supplied
  unit price or subtotal.
- Corkage is initially a normal priced extra with no inventory ownership. The
  chosen catalog definition decides whether it is flat or quantity-based.
- Early check-in is an overnight-only operational extra with a configured
  `HH:mm` arrival time. Its time must be earlier than the normal overnight
  arrival and earlier than checkout. The selected time is snapshotted as the
  reservation's effective check-in time.
- The first release supports at most one schedule-changing extra per booking.
  Conflicting operational effects are rejected explicitly rather than resolved
  by ordering.
- Extras are optional and do not consume accommodation or day-tour capacity in
  the first release. Any future extra with finite stock, staffing capacity, or
  a separate reservation window requires its own transactional availability
  design.
- Catalog edits affect only new quotes/submissions. Existing payment requests
  and reservations retain extra name, pricing rule, unit price, quantity,
  subtotal, applicability, and operational-effect snapshots.
- Selected extras form part of the idempotency fingerprint. A changed selection
  or quantity requires a new idempotency key and fresh authoritative quote.
- Extras are paid as part of the booking's required full payment. They are not
  equipment-rental charges and do not create a second ledger.
- Extras cannot be silently added, removed, repriced, or edited after payment
  submission. Post-booking adjustments, waivers, refunds, and substitutions are
  deferred until an explicit append-only financial workflow is approved.

## Data and contract design

Plan the smallest schema that keeps catalog state separate from historical
booking facts:

- `BookingExtra` (working name): mutable catalog identity, slug/name,
  description, status, allowed package types, pricing mode, current price,
  quantity rules, optional early-check-in time, and timestamps.
- Payment-request snapshot: selected extra ID plus immutable display, pricing,
  quantity, subtotal, and operational-effect fields. Increment the booking
  snapshot version while retaining parsers for versions 1 and 2.
- `ReservationExtra` (working name): immutable approved-booking snapshot rows
  linked to the reservation. Do not depend on the live catalog to render or
  enforce historical bookings.
- Reservation pricing: retain package and entrance subtotals, add an extras
  subtotal, and define total as package + entrance + extras. Database checks
  should prevent negative amounts and inconsistent snapshot totals.

Expected frontend-facing contract changes:

- Public active-extra discovery filtered by package or package type.
- Staff CRUD/status management for the extras catalog with explicit permissions
  and audit events.
- Quote and combined checkout inputs accept selected extra IDs and allowed
  quantities.
- Quote, payment-request detail, reservation detail, and public lookup return
  selected extra snapshots and `extrasSubtotal` alongside the authoritative
  total.
- Early check-in is reflected in the returned saved schedule so clients do not
  need to interpret operational-effect metadata to know the arrival window.

Exact route names, DTOs, permissions, enums, limits, and migration constraints
will be finalized during Part 1 using existing feature patterns.

## Implementation sequence

### Part 1 — decisions and catalog foundation

**Implemented 2026-09-20.** The initial catalog contains active Early Check-in
(PHP 500 flat, all overnight packages, effective arrival 10:00) and Corkage
(PHP 500 per quantity, day-tour and overnight, maximum 10). Staff may create
arbitrary extras within the supported pricing/effect rules. Catalog edits
apply prospectively; immutable request/reservation snapshots arrive in Parts 2
and 3.

- Confirm the initial extras, prices, applicability, quantity limits, and early
  check-in time.
- Finalize pricing/effect enums and compatibility rules.
- Add Prisma catalog models, constraints, migration, permissions, audit actions,
  Zod DTOs, staff management routes, and public active-extra discovery.
- Do not expose selections in checkout until quote and submission use the same
  authoritative calculator.

### Part 2 — authoritative pricing and snapshots

**Implemented 2026-09-20.** Quote and multipart checkout accept selected extra
IDs and permitted quantities. The authoritative calculator resolves the active
catalog, validates applicability and conflicts, calculates all four pricing
modes, returns line snapshots and `extrasSubtotal`, and includes extras in the
full-payment total. Checkout recalculates the same data transactionally,
includes selections in its idempotency fingerprint, and stores version 3
snapshots while version 1/2 parsing remains supported. Early check-in is
reflected in the quoted and snapshotted effective schedule.

- Add selections to quote and checkout inputs.
- Resolve catalog rows and calculate extra line subtotals inside the existing
  pricing/availability transaction.
- Version the payment-request snapshot and idempotency fingerprint.
- Recalculate selections at submission, reject stale/inactive/inapplicable
  extras, and include extras in the exact full-payment requirement.

### Part 3 — approval, reservation persistence, and stay behavior

**Implemented 2026-09-20.** Approval materializes immutable reservation-extra
rows in the reservation transaction, stores `extrasSubtotal`, and preserves the
version 3 effective schedule. Public and staff reservation responses return
the saved lines without consulting the mutable catalog. Database constraints
enforce nonnegative, internally consistent reservation totals and extra-line
subtotals.

- Materialize immutable reservation-extra rows during payment approval in the
  same transaction as reservation and payment creation.
- Persist `extrasSubtotal` and the effective saved schedule.
- Return snapshot lines in public/staff reservation responses and payment-review
  responses.
- Verify that early-check-in readiness uses the saved effective time and that
  catalog changes cannot alter an existing stay.

### Part 4 — integration, verification, and handoff

**Completed 2026-09-20.** Swagger schemas/examples and the frontend guide now
cover discovery, selection, authoritative totals, snapshots, saved schedule,
and staff catalog permissions. Formatting, lint, unit tests, build, and Prisma
validation pass. Database-backed route, migration, and constraint verification
completed against the isolated repository Docker PostgreSQL target: all 29
migrations applied from empty, migration status is current, schema diff reports
no difference, and all 23 E2E suites (132 tests) pass. Lint, all 50 unit suites
(393 tests), build, formatting, and Prisma validation also pass.

- Add Swagger examples and update the frontend integration guide only after the
  corresponding APIs exist.
- Cover permissions, audit redaction, validation, stale quotes, idempotent
  retries, price changes, review approval, public lookup, and historical
  compatibility.
- Run formatting, lint, unit tests, build, route E2E tests, Prisma validation,
  and schema-diff checks. Run concurrency and constraint verification only
  against an explicitly approved development/test PostgreSQL database.
- Record the completed milestone in `archives/`, then decide whether
  non-production rollout/readiness or another approved feature becomes the next
  active plan.

## Part 1 decision record

The owner confirmed:

1. Early Check-in at PHP 500 flat for all overnight packages, with a 10:00
   effective arrival and fixed quantity one.
2. Corkage at PHP 500 per quantity for day-tour and overnight packages, with a
   maximum quantity of 10.
3. Staff may create arbitrary catalog extras using the supported pricing rules
   and the predefined early-check-in operational effect.

## Explicitly deferred

- Non-production rollout/readiness verification; its preserved plan is in
  [`archives/frontend-cutover-and-rollout-readiness-deferred.md`](./archives/frontend-cutover-and-rollout-readiness-deferred.md).
- Extras with scarce inventory, per-date quotas, time-slot capacity, automatic
  tax/service-charge rules, coupons, bundles, or dependencies between extras.
- Post-submission extra changes, staff waivers, partial refunds, substitutions,
  and automated reconciliation.
- Payment-gateway automation, notifications, offline synchronization, and
  production deployment/data changes unless separately authorized.

## Completion rule

Milestone 17 is complete only when catalog management, authoritative quote and
submission pricing, immutable payment/reservation snapshots, early-check-in
schedule enforcement, permissions/audit, tests, Swagger, and frontend handoff
documentation are aligned. Archive this plan and update the milestone index
only after the owner approves the verified result.
