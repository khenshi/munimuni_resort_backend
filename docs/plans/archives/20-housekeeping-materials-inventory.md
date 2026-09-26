# Milestone 20: Housekeeping Materials Inventory

**Status:** Completed on 2026-09-26.

## Delivered

- Added decimal quantity tracking for `CONSUMABLE` and `LINEN` materials.
- Added immutable stock movements for stock-in, issue, return-to-stock, and
  manager-authorized adjustments.
- Added optional housekeeping-task linkage, idempotent movement posting, and
  transactionally locked non-negative balances.
- Added low-stock and out-of-stock derived states, staff permissions, audit
  records, Zod/Swagger contracts, and frontend integration notes.
- Linen inventory represents clean available stock only; laundry and dirty
  states remain deferred.

## Migration and frontend notes

- Migration `20260926010000_housekeeping` creates an empty material catalog;
  existing stock requires explicit stock-in movements.
- Balances are decimal strings in the API. Corrections append opposing
  movements; movement history is never edited or deleted.
- The frontend guide documents material catalog, movement, return, adjustment,
  and low-stock contracts.

## Verification

- Focused housekeeping material service, DTO, permission, and controller tests
  passed during implementation.
- Build and lint passed for the completed milestone. Full repository
  verification is rerun with the next active milestone.

## Deferred

Suppliers, purchasing, costs, purchase orders, transfers, notifications,
laundry-state tracking, automatic task consumption, and barcode/expiry
tracking remain outside this milestone.
