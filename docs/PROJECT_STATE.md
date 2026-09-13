# Project State

Last updated: 2026-09-13

## Implemented

- Production-oriented NestJS foundation, validated configuration, health checks,
  Swagger, structured logging, CORS, throttling, and deployment configuration.
- Staff identity, JWT authentication with revocable refresh sessions, account
  administration, database-backed RBAC, resort settings, and audit logs.
- Accommodation, amenity, package, equipment, and Cloudinary-backed image
  profiling/inventory.
- Public/staff reservations, availability, non-binding quotes, overnight
  per-night pricing, unit assignment, guest profiles, and occupant registration.
- Payment ledger, balances/refunds, deposit deadlines, expiration, customer
  payment-proof submission, and staff review/confirmation.
- On-site paid equipment rentals, full returns, rental accounting/extensions,
  independent checkout blockers and paginated staff queues.

Completed milestone details are under [`completed/`](./completed/).

## Current work

Customer/admin frontend integration is complete according to the project owner.
Milestone 15 implementation is approved and recorded in
[`completed/15-check-in-active-stay-and-check-out.md`](./completed/15-check-in-active-stay-and-check-out.md).
Its approved plan is retained in
[`plans/15-check-in-active-stay-and-check-out.md`](./plans/15-check-in-active-stay-and-check-out.md).
The owner requires complete guest lists for all check-ins and throughout active
stays, prohibits room changes during stays, and requests admin-configurable
overnight/day-tour arrival and departure times.

First implement [payment-first reservations and proof-review holds](./plans/15a-full-payment-and-minute-booking-holds.md):
checkout and proof are submitted together; no record or inventory hold exists
before submission. Accepted proof acquires a review hold after price/availability
checks; full verified payment creates a confirmed booking. No pre-submission
minute countdown is assumed. Review holds and conversion are implemented; reconciliation resolution and
deployment rollout remain separate work.

Prerequisite Parts 1–4 are approved and committed as `86f7491`, `6acd4b8`,
`e401252`, and `2fa4089`. Part 4 legacy cutover is complete in code:
both unpaid creation routes return 410, new quotes require full payment, settings
expose/update capacity only, and staff use combined proof submission plus
`payments:review` approval. Historical reservations, proofs, money, deposit
snapshots, and pending deadlines retain their existing behavior. See the
[frontend transition guide](./plans/payment-first-frontend-transition.md).

Part 4 verification passes: lint, formatting, build, Prisma validation, 40 unit
suites (242 tests), and 21 E2E suites (95 tests). The three prerequisite migrations remain
unapplied; tests mock persistence, and live constraint/concurrency verification is
required before rollout. Part 4 retains unused legacy settings columns and needs
no new migration. Reconciliation requests cannot directly be approved; automated
refund/alternative resolution remains separate work.

Milestone 15 Part 1 is approved and committed as `b47f646`. Defaults:
overnight 14:00/12:00 on booked start/end dates; day tour 08:00/17:00 on its service
date, Asia/Manila. Settings edits affect new submissions; saved request/booking
times remain unchanged. Version 2 requests save clocks, version 1 requests use
fixed defaults, and an additive migration initializes historical reservation
policy clocks without fabricating attendance. Owner approved both check-in
limits (at/after arrival, before departure); later lifecycle actions will enforce
them. Verification passes: lint, formatting, build, Prisma validation, 41 unit
suites (257 tests), and 21 E2E suites (100 tests). No migrations or seeds were run.

Milestone 15 Part 2 lifecycle/occupancy foundation is approved and committed as
`6ab6626`. It adds CHECKED_IN/CHECKED_OUT, nullable actual timestamps and
staff actor links, lifecycle response metadata, a unique-per-unit current
occupancy table, and check-in/check-out permissions for the four default roles.
Generic status updates cannot invoke lifecycle actions; active/finished stays
reject cancellation and assignment replacement. Scheduled capacity includes
checked-in/out bookings to retain original date protection after early departure.
Foundation verification was completed before Part 3; its migrations remain
unapplied.
Verification passes: lint, formatting, build, Prisma validation/schema diff,
41 unit suites (264 tests), and 21 E2E suites (102 tests). Migrations remain
unapplied; tests mock persistence, so live constraint/concurrency checks remain.

Milestone 15 Part 3 readiness and check-in/out actions are approved and committed
as `f720f38`. Actions enforce saved Manila time/date limits, complete
occupants, verified settlement, valid assignments and physical occupancy. Arrival
creates current occupancy; departure clears only current occupancy, retaining
scheduled assignment blocking and snapshots. Retries preserve timestamps/audits.
Staff active-stay guest corrections must stay complete; public/terminal edits are
blocked. On-site payments are allowed while checked in. Ledger, legacy proofs,
occupants and lifecycle share reservation locks. Overdue unit occupation is
included in quote/submission/approval and assignment/confirmation protection.
No new migration is required for Part 3. Verification passes: lint, formatting,
build, Prisma validation, 43 unit suites (297 tests), and 22 E2E suites (107 tests).
Persistence and concurrency are mocked; live database verification remains.

Milestone 15 Part 4 overdue queue filtering and final frontend guidance are
approved and committed as `3d4fd01`. Both overdue values select active
stays using saved Manila departure dates/clocks before pagination and counting.
Verification passes: lint, build, formatting, 43 unit suites (301 tests), and
22 E2E suites (108 tests). No migration is needed or applied.

## Known issues and attention

- The demo seed uses a public, fixed development password. It must never be run
  against production or treated as a real credential.
- Payment gateway processing, notifications, and offline synchronization are
  not implemented. Stay actions are implemented but not deployed.

## Next planned work

1. Milestone 16 implementation and completion documentation are approved. Code is
   approved through Part 4 (`6c0fc92`), with Part 3 `323b2de`, Part 2 `9dd9c61`,
   foundation `4c5d109`, configuration `cc6749f`, plan `6c5fafc`. See
   [the completion record](./completed/16-on-site-equipment-rentals.md).
   Final implementation verification passes lint, formatting, build, 48 unit
   suites (380 tests) and 23 E2E suites (132 tests). All nine pending payment-first, stay and rental migrations were applied on
   2026-09-13 to the configured database, identified by the owner as development.
   Prisma reports all 27 migrations up to date. Live rollback-only probes passed:
   12 validated rental constraints, six permissions, rental retry-key uniqueness,
   invalid quantity/cutoff/return metadata, positive charges/payments, one initial
   charge, void metadata and cross-session advisory lock exclusion/release.
   Temporary rental/charge/payment rows were rolled back. Live rental service
   verification follows below; no deployment or demo seed was run.
2. Live service verification Part 1 is approved as `6ee2033`. Prior migration/probe
   notes are approved as `8f0604d`. The new opt-in verifier rebuilds committed
   migrations in a uniquely named synthetic schema, isolates raw/ORM SQL and
   foreign keys, exercises real services, and removes only its own schema.
   Live tests passed competing quantity/individual issuance, concurrent issuance
   retries, return versus extension and recorded return retries. They exposed
   and fixed individual issuance passing redundant equipmentTypeId into nested
   assignment creation; Prisma derives it from the parent composite relation.
   Lint/build, 380 unit tests and 22 rental route E2E tests pass. No existing
   development records were changed and no deployment/demo seed ran.
   Part 2 expands the same script with real inventory-edit and checkout races.
   All 12 live scenarios pass, including the seven added inventory/checkout
   races. Build, lint and script formatting pass. The synthetic schema was
   removed; existing development records remain untouched. Part 2 is approved.
   Rental verification is complete within the agreed scope; next coordinate
   frontend cutover.
   Production rollout remains separately authorized work.
