# Housekeeping Material In-Use and Consumption Tracking

**Updated:** 2026-10-18 (Asia/Manila)
**Status:** Implemented and verified.

## Objective

Extend housekeeping material inventory so staff can see available stock,
in-use quantity, and the current room or processing location of each reusable
material. Replace the narrow `LINEN` kind with `REUSABLE`, add an explicit
consumption movement for consumables, and support room → laundry/maintenance →
stock transitions. The existing immutable movement ledger, transactional stock
updates, idempotency, and audit behavior remain the foundation.

The earlier Rental Equipment catalog work is complete and is no longer the
active plan. Its implementation and verification remain in Git history and
the focused frontend guide.

## Confirmed decisions

- Material kinds are `CONSUMABLE` and `REUSABLE`.
- Issuing either kind moves quantity from available stock into `inUseQuantity`.
- A consumable is closed with `CONSUME`; consumed quantity leaves the in-use
  balance permanently.
- A reusable material is closed with `RETURN_TO_STOCK`; it returns to the
  available balance after use.
- Unused or partially used consumables may be returned. For example, issue 10,
  consume 6, and return 4 closes the issue with zero in use.
- Current in-use holdings are located at `ROOM`, `LAUNDRY`, `MAINTENANCE`, or
  `GENERAL_USE`. The supply room is represented by on-hand stock, not an
  in-use holding.
- A checkout task is created for a released accommodation unit, but task
  creation does not move materials automatically. Staff records the removal,
  processing transfer, and replacement issue as separate inventory operations.
- `housekeepingTaskId` remains nullable. A task is work context, not a material
  location. If a task is supplied, its accommodation unit is the room context;
  room-bound movements without a task may provide the unit directly. Any
  supplied task or unit must exist and agree with the destination.
- Laundry or maintenance can continue after the checkout task is completed;
  material holdings and their processing state are independent of task status.
- The development database is disposable. No compatibility alias or historical
  `LINEN` conversion is required; the migration may be followed by the
  authorized development reset/reseed.

## Current gap

`HousekeepingMaterial` currently stores only `onHandQuantity`. `ISSUE`
decreases that quantity, but the API cannot distinguish material still in use
from material already consumed or identify whether reusable material is in a
room, laundry, or maintenance. There is no `CONSUME` movement, no current
holding/location record, and the `LINEN` enum value is too narrow for reusable
housekeeping supplies.

## Inventory model

### Material balances

Add `inUseQuantity` as a non-negative decimal balance alongside
`onHandQuantity`.

```text
available = onHandQuantity
in use    = inUseQuantity
```

Do not store a cumulative consumed balance in the material row. Consumption is
terminal and remains auditable through `CONSUME` movement lines; reports can
aggregate those movements by period or task. The material response adds
`inUseQuantity` while retaining the existing on-hand-based `stockState`.

`inUseQuantity` is the current aggregate balance. Add a
`HousekeepingMaterialHolding` current-state record for its location breakdown;
the service updates the aggregate and holdings in the same transaction and
tests reconcile the aggregate to the holding rows. The holding is current
state, not a replacement for the immutable movement ledger.

Each holding records the material, quantity, location, optional room, and
optional task context. A `ROOM` holding requires an accommodation unit. A
`LAUNDRY`, `MAINTENANCE`, or `GENERAL_USE` holding has no room requirement.
When a task is provided for a room movement, the server derives the room from
the task and rejects conflicting room data.

### Movement semantics

| Movement | On hand | In use | Rules |
| --- | ---: | ---: | --- |
| `STOCK_IN` | `+quantity` | unchanged | Adds received stock. |
| `ISSUE` | `-quantity` | `+quantity` | Requires enough on-hand stock and a destination holding. |
| `TRANSFER` | unchanged | unchanged | Moves a reusable holding between room, laundry, maintenance, or general use. |
| `RETURN_TO_STOCK` | `+quantity` | `-quantity` | Moves an outstanding holding back to available stock. |
| `CONSUME` | unchanged | `-quantity` | Only for `CONSUMABLE`; closes an outstanding holding permanently. |
| `DISPOSE` | unchanged | `-quantity` | Closes damaged or lost material with a reason. |
| `ADJUSTMENT_IN` | `+quantity` | unchanged | Requires a reason. |
| `ADJUSTMENT_OUT` | `-quantity` | unchanged | Requires a reason and cannot make on-hand stock negative. |

An issue may be closed in multiple transfer, return, consume, or dispose
movements, but the total closed amount cannot exceed the outstanding holding.
A consumable issued for 10, consumed for 6, and returned for 4 ends with 10
fewer available and zero in use. A reusable issued for 10, transferred from a
room to laundry, and returned after washing ends with the original available
balance and zero in use. `CONSUME` for `REUSABLE` is rejected. A replacement
issue is a new `ISSUE` from available stock to the room holding.

`beforeQuantity` and `afterQuantity` on movement lines continue to represent
on-hand values. Add `beforeInUseQuantity` and `afterInUseQuantity` so every
movement records both balances at the time it was posted.

### State protection

- Add database checks for non-negative on-hand and in-use quantities.
- Add database checks for non-negative holding quantities and valid room/location
  combinations.
- Lock all affected materials in deterministic order inside one transaction.
- Lock affected holding rows and destination keys when moving material between
  locations.
- Reject issues, transfers, returns, consumption, and disposal for inactive
  materials.
- Reject an issue when on-hand stock is insufficient.
- Reject a transfer, return, consume, or dispose movement when the source
  holding has insufficient quantity after previous closures.
- Allow `CONSUME` only for consumables and allow laundry/maintenance transfers
  only for reusable materials.
- Keep the existing rule that a material cannot be deactivated while stock
  remains; extend it to block deactivation while `inUseQuantity` remains.
- Do not automatically close holdings when a housekeeping task is completed.
  The room task and laundry/maintenance workflow have separate lifecycles.
- Do not alter historical movements when balances or metadata change.
- Reuse the current idempotency fingerprint behavior so retries return the
  original movement and changed payloads conflict.

Suppliers, costing, batches, expiry, warehouse locations, individual
linen/asset serial tracking, and automatic replenishment are outside this
milestone.

## Schema and migration

1. Rename the Prisma enum value and API value from `LINEN` to `REUSABLE`.
2. Add `HousekeepingMaterial.inUseQuantity` mapped to `in_use_quantity`,
   defaulting to zero and constrained to be non-negative.
3. Add `HousekeepingMaterialLocation` values for room, laundry, maintenance,
   and general use, plus `HousekeepingMaterialHolding` with quantity, location,
   optional accommodation unit, and optional task context.
4. Add `TRANSFER`, `CONSUME`, and `DISPOSE` to
   `HousekeepingMaterialMovementType`.
5. Add movement-line in-use before/after snapshots and holding/source fields
   needed to audit location transitions.
6. Preserve the nullable `housekeepingTaskId` and existing movement/source
   relationships. Generalize source validation from returns to all holding
   closure and transfer movements.
7. Create a new migration after the current housekeeping-material migration;
   do not edit applied migration history. Regenerate Prisma.
8. Because the deployed development database is disposable, apply the schema
   migration and reset/reseed it with current fixtures rather than guessing
   whether old issues were consumed or are still in use.

## Service and API changes

### Material endpoints

- Keep `/housekeeping/materials` and its existing permissions.
- Return `kind: CONSUMABLE | REUSABLE`, `onHandQuantity`, `inUseQuantity`,
  `stockState`, and status.
- Keep stock state based on on-hand quantity; in-use quantity is displayed
  separately and does not count as available stock.
- Keep material creation at zero balances.
- Allow metadata, threshold, and status updates using the existing manage
  permission, subject to the new in-use deactivation guard.

### Movement endpoints

Keep the existing movement routes and add:

```text
POST /housekeeping/material-movements/consume
POST /housekeeping/material-movements/transfer
POST /housekeeping/material-movements/dispose
```

The consume endpoint uses the existing `housekeeping-inventory:issue`
permission because it completes an issued supply rather than changing stock
directly. Transfer and disposal use the existing issue/adjust permissions
respectively. Their payloads identify the source holding and destination or
reason. `housekeepingTaskId` remains optional.

Update validation so:

- `ISSUE` requires a destination location; room destinations require an
  accommodation unit or a task that supplies one.
- `TRANSFER`, `RETURN_TO_STOCK`, `CONSUME`, and `DISPOSE` require an active
  source holding and cannot exceed its quantity.
- `RETURN_TO_STOCK` returns material from laundry, maintenance, or another
  active holding to available stock.
- `TRANSFER` cannot send consumables to laundry or maintenance and cannot move
  material to an invalid room/location combination.
- `STOCK_IN`, `ISSUE`, and adjustments cannot provide a source holding.
- Adjustments still require a reason.
- A movement cannot list the same material twice.
- Decimal quantities retain the existing precision and positive-value rules.

Update OpenAPI examples, response DTOs, audit snapshots, error responses, and
movement filters to include `REUSABLE`, location holdings, `TRANSFER`,
`CONSUME`, `DISPOSE`, in-use balances, source validation, and
insufficient-holding conflicts.

## Frontend contract

Add or update the housekeeping inventory guide with:

- `CONSUMABLE` and `REUSABLE` labels;
- available versus in-use quantities;
- current holdings by room, laundry, maintenance, or general use;
- the issue → consume workflow for consumables;
- the issue → laundry/maintenance → return workflow for reusable materials;
- the replacement issue workflow after used material leaves a room;
- optional housekeeping-task linking;
- source holding requirements and location conflict errors;
- deactivation restrictions while either balance is non-zero.

The Admin frontend should show both balances, provide a consume action for
outstanding consumable holdings, show the room or processing location for each
holding, and keep return available for outstanding laundry/maintenance
holdings. It should remove the `LINEN` value from forms, parsers, filters, and
fixtures. Frontend implementation remains separate from this backend plan.

## Implementation parts

### Part 1 — Schema, migration, and fixtures

- Update Prisma enums/models and create the migration.
- Update reset/demo fixtures, test-account documentation, and generated client.
- Reset/reseed the disposable development database after migration.
- Seed reusable holdings and verify no `LINEN` enum value remains in current
  runtime schema or seed data.

### Part 2 — Service and contract behavior

- Implement balance transitions and source-issue closure validation.
- Add holding creation and transfer/consume/dispose endpoints while preserving
  nullable task linking.
- Resolve room context from a supplied task and reject conflicting room data.
- Keep task completion independent from material holding closure.
- Update DTOs, controllers, permissions, audit details, examples, and error
  responses.
- Keep transactions, deterministic row locks, idempotency, and append-only
  movement history.

### Part 3 — Tests and documentation

- Add unit coverage for issue, room/task context, room → laundry/maintenance
  transfer, replacement issue, partial/full consume, reusable return, unused
  consumable return, invalid source holding, over-transfer/over-return/
  over-consume, inactive materials, insufficient stock, deactivation guards,
  and retries.
- Add HTTP E2E coverage for the new response fields, holding/location routes,
  enum replacement, permission behavior, and conflict responses.
- Add concurrency checks proving two issues cannot overspend stock and two
  transfers/closures cannot overspend the same holding.
- Run Prisma validation/generation, lint, build, full unit tests, relevant HTTP
  E2E tests, and the guarded development reset verification.
- Update the housekeeping frontend guide and documentation index.
- Obtain a deep review of the balance transitions and concurrency rules.

## Acceptance criteria

- Current material responses expose accurate available and in-use quantities.
- Current material responses identify each open in-use holding by location and,
  when applicable, room and task context.
- `LINEN` is replaced by `REUSABLE` in the current schema, API, fixtures, and
  documentation.
- Issuing decreases on-hand and increases in-use atomically.
- Consuming a consumable decreases in-use without returning it to stock.
- Returning an issued material increases on-hand and decreases in-use, whether
  the material is reusable or an unused portion of a consumable.
- Reusable materials can move through a room, laundry, and maintenance holding
  before returning to stock; consumables cannot be sent to laundry or
  maintenance.
- Replacement issues create new room holdings while the removed material stays
  in its processing holding until returned or disposed.
- No balance or holding can become negative, and source holdings cannot be
  closed twice.
- `housekeepingTaskId` is nullable and optional while supplied task IDs are
  validated.
- Completing a housekeeping task does not silently return or consume material.
- Duplicate requests are idempotent and changed retries conflict.
- Existing stock-state behavior remains based on on-hand quantity.
- Schema, DTOs, OpenAPI, permissions, seed data, frontend guidance, and tests
  agree on the new contract.

## Out of scope

Supplier and purchase-order workflows, cost valuation, batches and expiry,
arbitrary warehouse locations, individual linen/asset serial tracking,
automatic issue creation from task status, and unrelated booking or
rental-equipment changes.

## Implementation and verification record

- Added `HousekeepingMaterialHolding`, stored `inUseQuantity`, room and
  processing locations, and immutable before/after in-use movement snapshots.
- Replaced the active `LINEN` contract with `REUSABLE` and added `TRANSFER`,
  `CONSUME`, and `DISPOSE` movements. Issue lineage remains attached to each
  holding, including zeroed holdings retained for audit references.
- Added protected consume, transfer, and disposal routes using the existing
  housekeeping inventory permissions. Task links remain optional context, and
  supplied task/unit combinations are validated against the room.
- Updated seed/reset fixtures, permissions, OpenAPI examples, unit and HTTP
  tests, and the focused Admin frontend integration guide.
- Prisma validation/generation and the application build passed. Lint passed.
  All 76 unit suites passed with 777 tests; all 35 HTTP E2E suites passed with
  278 tests.
- The isolated-schema database verifier passed concurrent issue, idempotent
  retry, competing closure, transfer, reconciliation, task-independence, and
  audit-rollback scenarios, then removed its synthetic schema.
- Migration `20261017020000_housekeeping_material_holdings` was applied to the
  explicitly approved disposable Neon development database. The guarded reset
  and reseed completed with all 65 application tables and enum/status coverage
  checks populated, including four housekeeping material holdings, while
  preserving 22 gallery rows.
- A deep implementation and final source-edge review found no remaining balance,
  idempotency, or concurrency blockers. The Admin frontend implementation is a
  separate task and should follow the focused integration guide.
