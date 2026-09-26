# Current Plan: Housekeeping Materials Inventory

**Status:** Active. Milestone 20 adds quantity tracking for housekeeping
consumables and reusable linens.

**Last updated:** 2026-09-26

## Goal

Provide staff with an auditable, resort-wide stock ledger for housekeeping
materials. Consumables and clean reusable linens are tracked as decimal
quantities with configurable units of measure. Material usage may be linked to
housekeeping tasks but is never automatically deducted or required for task
completion.

## Scope and behavior

- Track `CONSUMABLE` and `LINEN` materials with unique SKUs, configurable units,
  active/inactive state, current balance, and low-stock threshold.
- Track immutable batch movements: `STOCK_IN`, `ISSUE`, `RETURN_TO_STOCK`,
  `ADJUSTMENT_IN`, and `ADJUSTMENT_OUT`.
- Allow staff to issue consumables or linens and optionally link the movement to
  a housekeeping task.
- Allow unused consumables and clean linens to return to stock only by
  referencing the original issue; a return cannot exceed the unreturned issue
  quantity.
- Require manager-authorized reasons for stock adjustments. Never edit or
  delete a movement; corrections append an opposing movement.
- Keep stock non-negative under concurrent operations. Exact retries use an
  idempotency key and payload fingerprint.
- Derive `IN_STOCK`, `LOW_STOCK`, and `OUT_OF_STOCK` from the balance and
  threshold. Expose low-stock filtering without notifications.
- Treat linen inventory as clean available stock only. Dirty, in-use, and
  laundry states are deferred.
- Do not include suppliers, costs, purchase orders, stock transfers, barcode
  scanning, expiry dates, or automatic task consumption.

## API and authorization

- Add staff material routes under `/api/v1/housekeeping/materials`.
- Add immutable movement routes under `/api/v1/housekeeping/material-movements`
  with separate stock-in, issue, return, and adjustment operations.
- Add `housekeeping-inventory:read`, `housekeeping-inventory:manage`,
  `housekeeping-inventory:stock-in`, `housekeeping-inventory:issue`,
  `housekeeping-inventory:return`, and `housekeeping-inventory:adjust`
  permissions.
- Give full inventory access to `SUPERADMIN`, `ADMIN`, and `MANAGER`.
- Give the `HOUSEKEEPING` role read, issue, and return access. Front desk has no
  inventory permissions.
- Add safe audit records for catalog changes and every posted movement.
- Add Zod DTOs, serialized responses, Swagger examples, and frontend contract
  documentation.

## Data and verification

- Add material, movement, and movement-line Prisma models with decimal fields,
  indexes, foreign keys, non-negative checks, and an immutable idempotency key.
- Maintain the material balance as a transactionally updated projection of the
  movement ledger while locking all affected materials in stable order.
- Existing databases start with an empty material catalog and require no stock
  backfill.
- Verify batch atomicity, decimal serialization, stock-state filters,
  insufficient-stock failures, return limits, concurrent issues, idempotent
  retries, permissions, audit records, migration rollback, controllers,
  services, and E2E behavior.
- Run `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e`.

## Deferred

Purchasing, suppliers, costs, purchase orders, multi-location transfers,
notifications, laundry-state tracking, task-completion inspection, automatic
material formulas, and non-housekeeping inventory remain outside this
milestone.
