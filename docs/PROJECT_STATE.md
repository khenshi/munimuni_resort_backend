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

Prerequisite Part 1 is approved and committed as `86f7491`. Part 2 combined
checkout/proof submission and lookup, versioned snapshots, review-held capacity/
units, and idempotent private-proof handling are implemented for owner review.
Price/amount/inventory conflicts retain a reconciliation request without a hold.
Migrations are not applied. Staff review/conversion is Part 3; existing booking
routes and deposit settings still use the legacy flow until Part 4. Part 2 has
not been committed.

Part 2 verification passes: lint, formatting, build, Prisma validation, 39 unit
suites (215 tests), and 20 E2E suites (85 tests). Tests use mocked persistence;
live migration/constraint verification remains before database rollout.

## Known issues and attention

- The demo seed uses a public, fixed development password. It must never be run
  against production or treated as a real credential.
- Payment gateway processing, notifications, offline synchronization, and
  check-in/check-out are not implemented.

## Next planned work

1. Review prerequisite Part 2, then commit only after owner approval.
2. Implement staff conversion/rejection and legacy transition in separate review
   parts.
3. Finalize configurable arrival/departure times and implement stay operations.
4. Follow with reservation-linked/walk-in equipment rental operations.
