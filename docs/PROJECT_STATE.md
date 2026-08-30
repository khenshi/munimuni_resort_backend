# Project State

Last updated: 2026-08-31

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

Frontend integration stabilization before the next backend milestone. The admin
frontend's individual-equipment validator currently expects inherited images at
`equipmentType.images`; the backend contract returns them at asset-level
`images`. The frontend validator/type must be corrected.

## Known issues and attention

- The `docs/completed/` reorganization is present in the working tree but must
  be staged as renames/additions before pushing.
- The demo seed uses a public, fixed development password. It must never be run
  against production or treated as a real credential.
- Payment gateway processing, notifications, offline synchronization, and
  check-in/check-out are not implemented.

## Next planned work

1. Finish customer/admin frontend contract integration and update its route
   status document.
2. Plan and implement Milestone 15: check-in, active-stay, and check-out flow.
3. Follow with reservation-linked/walk-in equipment rental operations.
