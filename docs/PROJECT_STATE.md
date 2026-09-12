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
minute countdown is assumed. Review-hold schema, reconciliation, and legacy
contract rollout remain to finalize.

Prerequisite Parts 1 and 2 are approved and committed as `86f7491` and `6acd4b8`.
Part 3 staff queue/detail, approval into one fully paid confirmed reservation,
hold transfer, and rejection/release are implemented for owner review. Review
uses existing `payments:review` authority. Paid-at-creation bookings have nullable
payment deadlines; legacy pending deadlines remain intact. Part 3 is uncommitted.

Part 3 verification passes: lint, formatting, build, Prisma validation, 40 unit
suites (243 tests), and 21 E2E suites (91 tests). Migrations are not applied;
tests use mocked persistence, and live constraint/concurrency verification remains
before database rollout. Existing booking routes/deposit settings still use the
legacy flow until Part 4. Reconciliation requests cannot directly be approved.

## Known issues and attention

- The demo seed uses a public, fixed development password. It must never be run
  against production or treated as a real credential.
- Payment gateway processing, notifications, offline synchronization, and
  check-in/check-out are not implemented.

## Next planned work

1. Review prerequisite Part 3, then commit only after owner approval.
2. Finalize and implement the legacy creation/settings transition as Part 4.
3. Finalize configurable arrival/departure times and implement stay operations.
4. Follow with reservation-linked/walk-in equipment rental operations.
