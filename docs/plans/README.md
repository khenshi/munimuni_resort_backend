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

[Milestone 16: On-site Equipment Rentals](./16-on-site-equipment-rentals.md)
is approved as `6c5fafc`. Confirmed: on-site only, full payment before issue,
and outstanding rentals block linked stay checkout. Only checked-in guests
qualify; durations/extensions are prepaid and extra charges are staff-assessed.
Owner-configurable same-day rental opening/cutoff clocks use Asia/Manila;
defaults are 06:00 opening and 17:00 cutoff.
Custom minute-interval equipment rates (e.g. PHP 50/3 minutes) are included
in the draft, with prepaid whole blocks and saved rates.
Part 1a rental hours and interval pricing is approved as `cc6749f`. Part 1b
ownership/ledger foundation is approved as `4c5d109`. Part 2 paid issuance
and inventory/checkout guards are approved as `9dd9c61`. Part 3 full returns,
charges, payments/corrections and timed extensions are approved as `323b2de`.
Part 4 paginated staff queues and integration guidance are approved as `6c0fc92`.
See the [completion record](../completed/16-on-site-equipment-rentals.md).
Database verification and deployment remain separate.

[Milestone 15: Check-in, Active Stay, and Check-out](./15-check-in-active-stay-and-check-out.md)
is implemented and approved; see its [completion record](../completed/15-check-in-active-stay-and-check-out.md).
Frontend integration completion predates these new contracts. The
[payment-first reservation prerequisite](./15a-full-payment-and-minute-booking-holds.md) is also implemented:
checkout and proof arrive together, then accepted proof holds inventory during
review. No separate unpaid checkout record or minute countdown is planned.
Prerequisite Parts 1–3 are approved and committed. Part 4 retires unpaid creation,
changes quotes/settings, and preserves historical booking/proof behavior; it is
approved and committed as `2fa4089`. Reconciliation resolution and database rollout remain.
See the [frontend transition guide](./payment-first-frontend-transition.md).

## Completed plan records

- [Milestone 10: Reservations and Unit Assignment](./10-reservations.md)
- [Milestone 11: Media and Profile Images](./11-media-and-profile-images.md)
- [Milestone 12: Guest Profiles and Occupant Registration](./12-guest-profiles-and-occupants.md)
- [Milestone 13: Payments and Reservation Balances](./13-payments-and-balances.md)
- [Milestone 14: Reservation Deposits and Payment Proofs](./14-reservation-deposits-and-payment-proofs.md)

Milestone 15 Part 1 configurable stay times and saved schedule contracts are
approved and committed as `b47f646`. Part 2 lifecycle/occupancy persistence and
contracts are approved and committed as `6ab6626`. Part 3 transactional
readiness/actions and cooperating guards are committed as `f720f38`; overdue list
filtering and final stay integration documentation are approved and committed
as `3d4fd01`. Database rollout remains separate.
