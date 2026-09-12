# Planned Milestones

This directory contains living plans for milestones that have not been
implemented yet. These documents may change as resort workflows become clearer.

## How to maintain these plans

- Update the relevant plan whenever a business rule changes.
- Record important decisions in the plan's decision log.
- Keep unresolved questions visible instead of silently assuming answers.
- Do not describe planned routes or models as currently available.
- When a milestone is approved and implemented, create its final numbered file
  in `docs/` and remove or mark the planning document as completed.
- Update the frontend integration guide only after the API contract exists.

## Current sequence

[Milestone 15: Check-in, Active Stay, and Check-out](./15-check-in-active-stay-and-check-out.md)
is in scope definition. Frontend integration is complete. First implement the
[payment-first reservation prerequisite](./15a-full-payment-and-minute-booking-holds.md);
checkout and proof arrive together, then accepted proof holds inventory during
review. No separate unpaid checkout record or minute countdown is planned.
Review-hold design, reconciliation, and legacy rollout remain to finalize.
Prerequisite Part 1 persistence/input contracts are approved and committed.
Part 2 combined submission/lookup and review holds are ready for owner review;
staff conversion/rejection and legacy route transition are subsequent parts.

## Completed plan records

- [Milestone 10: Reservations and Unit Assignment](./10-reservations.md)
- [Milestone 11: Media and Profile Images](./11-media-and-profile-images.md)
- [Milestone 12: Guest Profiles and Occupant Registration](./12-guest-profiles-and-occupants.md)
- [Milestone 13: Payments and Reservation Balances](./13-payments-and-balances.md)
- [Milestone 14: Reservation Deposits and Payment Proofs](./14-reservation-deposits-and-payment-proofs.md)
