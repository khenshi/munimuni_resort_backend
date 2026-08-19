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

1. [Milestone 7: Accommodation Inventory](./07-accommodation-inventory.md)
2. [Milestone 8: Packages](./08-packages.md)
3. [Milestone 9: Reservations and Unit Assignment](./09-reservations.md)

The sequence is intentional: packages require accommodation types, and
reservations require both packages and physical accommodation inventory.
