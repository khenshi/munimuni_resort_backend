# Project State

Last updated: 2026-09-12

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

Completed milestone details are under [`completed/`](./completed/).

## Current work

Customer/admin frontend integration is complete according to the project owner.
Milestone 15 scope is being defined in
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

Milestone 15 Part 2 lifecycle/occupancy foundation is implemented for owner review
and uncommitted. It adds CHECKED_IN/CHECKED_OUT, nullable actual timestamps and
staff actor links, lifecycle response metadata, a unique-per-unit current
occupancy table, and check-in/check-out permissions for the four default roles.
Generic status updates cannot invoke lifecycle actions; active/finished stays
reject cancellation and assignment replacement. Scheduled capacity includes
checked-in/out bookings to retain original date protection after early departure.
No lifecycle endpoint or occupancy writer exists yet; overdue occupancy queries,
complete active-stay occupant edits, and on-site ledger eligibility are Part 3.
Verification passes: lint, formatting, build, Prisma validation/schema diff,
41 unit suites (264 tests), and 21 E2E suites (102 tests). Migrations remain
unapplied; tests mock persistence, so live constraint/concurrency checks remain.

## Known issues and attention

- The demo seed uses a public, fixed development password. It must never be run
  against production or treated as a real credential.
- Payment gateway processing, notifications, offline synchronization, and
  check-in/check-out are not implemented.

## Next planned work

1. Review Milestone 15 Part 2 foundation, then commit after owner approval
   and implement readiness/actions with cooperating inventory/guest/ledger guards.
2. Coordinate frontend/backend cutover and verify migrations/concurrency before rollout.
3. Finalize configurable arrival/departure times and implement stay operations.
4. Follow with reservation-linked/walk-in equipment rental operations.
