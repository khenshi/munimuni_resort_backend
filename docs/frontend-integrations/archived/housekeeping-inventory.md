# Housekeeping material inventory

**Status:** Finished — backend contract and Admin frontend integration implemented

All routes use the `/api/v1` prefix and staff bearer authentication. Materials
are `CONSUMABLE` or `REUSABLE`. Replace the retired `LINEN` value in Admin forms,
filters, parsers, and fixtures.

## Current stock and holdings

`GET /housekeeping/materials` and `GET /housekeeping/materials/:id` require
`housekeeping-inventory:read`. The list accepts `search`, `kind`, `status`,
`stockState`, `page`, and `limit` (maximum 100).

```json
{
  "id": "material-uuid",
  "sku": "TOWEL",
  "name": "Bath towel",
  "description": null,
  "kind": "REUSABLE",
  "unitOfMeasure": "PIECE",
  "lowStockThreshold": "5",
  "onHandQuantity": "16",
  "inUseQuantity": "4",
  "holdings": [
    {
      "id": "holding-uuid",
      "originMovementId": "original-issue-uuid",
      "quantity": "2",
      "location": "ROOM",
      "accommodationUnitId": "unit-uuid",
      "accommodationUnit": { "id": "unit-uuid", "code": "ROOM-1", "name": "Room 1" },
      "housekeepingTaskId": "task-uuid"
    },
    {
      "id": "laundry-holding-uuid",
      "originMovementId": "original-issue-uuid",
      "quantity": "2",
      "location": "LAUNDRY",
      "accommodationUnitId": null,
      "accommodationUnit": null,
      "housekeepingTaskId": null
    }
  ],
  "stockState": "IN_STOCK",
  "status": "ACTIVE",
  "createdAt": "2026-10-17T00:00:00.000Z",
  "updatedAt": "2026-10-17T00:00:00.000Z"
}
```

UUID placeholders in this guide must be replaced with actual UUIDs. All
quantities are decimal strings with at most three fractional digits. Available
stock is `onHandQuantity`; stock state uses only this balance. `inUseQuantity`
equals the sum of current holding quantities. Only positive holdings appear in
material responses. Historical zero-balance holdings remain referenced by the
movement ledger.

Each issue or transfer creates a separate destination holding; holdings retain
their original issue lineage and are not merged. Group holdings for display by
room/location as needed, but retain the selected holding ID for later actions.
A holding ID identifies outstanding quantity; a task ID does not.

`POST /housekeeping/materials` and `PATCH /housekeeping/materials/:id` require
`housekeeping-inventory:manage`. Creation accepts `sku`, `name`, nullable
`description`, `kind`, `unitOfMeasure`, and `lowStockThreshold` (default `"0"`)
and starts both balances at zero. Update accepts name, description, unit,
threshold, and status; kind and SKU are immutable. Both balances must be zero
before deactivation. Inactive materials cannot receive inventory movements.

## Posting movements

All posting routes return `201` with the immutable movement. Every request
requires a UUID `idempotencyKey`, the route's matching `type`, and 1–100 `lines`.
Each line contains `materialId`, positive decimal-string `quantity`, and, for
holding actions, `sourceHoldingId`. A material can appear only once per request;
post separate movements to close multiple holdings of the same material.

Common optional fields are nullable `housekeepingTaskId`, `reference` (150
characters), and `reason` (500 characters). Disposal and adjustments require a
nonempty reason. `sourceMovementId` is optional for holding actions; when
provided it must match every source holding's original issue. The server derives
it when all lines share one original issue; mixed origins return null.

| Route under `/housekeeping/material-movements` | `type` | Permission | Available / in use |
| --- | --- | --- | --- |
| `POST /stock-in` | `STOCK_IN` | `housekeeping-inventory:stock-in` | + / unchanged |
| `POST /issue` | `ISSUE` | `housekeeping-inventory:issue` | − / + |
| `POST /transfer` | `TRANSFER` | `housekeeping-inventory:issue` | unchanged / unchanged |
| `POST /return` | `RETURN_TO_STOCK` | `housekeeping-inventory:return` | + / − |
| `POST /consume` | `CONSUME` | `housekeeping-inventory:issue` | unchanged / − |
| `POST /dispose` | `DISPOSE` | `housekeeping-inventory:adjust` | unchanged / − |
| `POST /adjustment` | `ADJUSTMENT_IN` or `ADJUSTMENT_OUT` | `housekeeping-inventory:adjust` | + or − / unchanged |

### Issue to a room or general use

```json
{
  "type": "ISSUE",
  "idempotencyKey": "request-uuid",
  "housekeepingTaskId": "task-uuid",
  "destination": { "location": "ROOM" },
  "lines": [{ "materialId": "material-uuid", "quantity": "10" }]
}
```

`destination` is required for issue and transfer and prohibited on other
movements. Locations are `ROOM`, `GENERAL_USE`, `LAUNDRY`, or `MAINTENANCE`.
`ROOM` requires `destination.accommodationUnitId` or a housekeeping task that
supplies its room. If both are supplied, they must agree. Non-room destinations
must omit the accommodation unit. Consumables may be issued to a room or general
use; reusable materials may also go directly to laundry or maintenance.
Stock-in, issue, and adjustments must omit source holdings and source movement.

Task linking is optional. Tasks may be completed while holdings remain open.
For returns, consumption, disposal, or transfers from a room to processing/general
use, a supplied task must match the source room. For transfers into another room,
the task must match the destination room. A processing holding may retain a task
as work context; it does not become a room holding. Task completion never returns, consumes, or transfers material.

### Consume part and return the unused remainder

After issuing 10 units of a consumable, save the response line's
`destinationHolding.id`. Consume 6:

```json
{
  "type": "CONSUME",
  "idempotencyKey": "consume-request-uuid",
  "lines": [{ "materialId": "material-uuid", "sourceHoldingId": "holding-uuid", "quantity": "6" }]
}
```

Return the unused 4 through `/return` with `type: "RETURN_TO_STOCK"` and the
same `sourceHoldingId`, plus a new idempotency key. Available stock increases by
4, in-use becomes zero, and consumption history records 6. `CONSUME` accepts
only consumables. Unused consumables can be returned in full or in portions.

### Room removal, laundry/maintenance, and replacement

Checkout creates the room's housekeeping task. Staff records material movements
separately:

1. Transfer used reusable materials from the room holding to `LAUNDRY` or
   `MAINTENANCE` with `/transfer`.
2. Issue replacement materials from available stock into the room with `/issue`.
3. Complete the room task when the room is ready.
4. Return clean or repaired materials from their processing holding with
   `/return`, even after the task has completed.

```json
{
  "type": "TRANSFER",
  "idempotencyKey": "transfer-request-uuid",
  "destination": { "location": "LAUNDRY" },
  "lines": [{ "materialId": "material-uuid", "sourceHoldingId": "room-holding-uuid", "quantity": "4" }]
}
```

Transfer accepts only reusable materials. It can split an outstanding holding;
use the returned new `destinationHolding.id` for the next action on the moved
quantity. Transfers preserve the original issue lineage. Return/disposal uses
the source holding's remaining quantity, regardless of how many transfers
preceded it. Dispose permanently removes damaged or lost in-use quantity and
requires a reason. To write off available stock, use `ADJUSTMENT_OUT`.

## Movement responses and history

`GET /housekeeping/material-movements` and `GET /housekeeping/material-movements/:id`
require `housekeeping-inventory:read`. History filters include `type`,
`materialId`, `housekeepingTaskId`, `createdByUserId`, `sourceHoldingId`,
`location`, `accommodationUnitId`, ISO `from`/`to`, `page`, and `limit`.
Location/room filters match either source or destination; they filter historical
movement locations, not current holding quantities.

Movement responses include `id`, `type`, nullable `housekeepingTaskId`,
`sourceMovementId`, `reference`, `reason`, a safe `createdBy` summary, `createdAt`,
and lines. Each line returns:

- `id`, `material` (`id`, `sku`, `name`, `kind`, `unitOfMeasure`), and `quantity`;
- `beforeQuantity` / `afterQuantity` for available stock;
- `beforeInUseQuantity` / `afterInUseQuantity` for aggregate in-use stock;
- nullable `sourceHolding` / `destinationHolding` with holding ID, original issue,
  location, room summary, and task context. These location references omit current
  quantity; refresh the material response for outstanding quantities.

Movements and audits are recorded in the same transaction as both balances and
holdings. Exact retries return the existing movement; changed quantity, source,
destination, task, reference, reason, type, or actor with the same key returns
`409`. Decimal formatting and line order are normalized for idempotency. Retain
the same key on network retry and generate a new key for a new operation.

## Errors and Admin actions

| Status | Meaning / action |
| --- | --- |
| `400` | Invalid kind/quantity/duplicate material, missing or prohibited source/destination, invalid task-room combination, wrong holding material/original issue, reusable consumption, consumable transfer/processing, or missing reason. Correct the form. |
| `401` / `403` | Missing authentication or permission. Gate each action using the table above. |
| `404` | Material, task, room, or source holding does not exist. Refresh the data. |
| `409` | Insufficient available stock or source holding, inactive material, nonzero-balance deactivation, duplicate SKU, changed idempotent intent, or quantity limit. Refresh balances/holdings before retrying a new intent. |

Show available and in-use quantities separately. Offer consume for consumable
holdings, transfer for reusable holdings, return for either kind, and disposal
only to staff with adjust permission. Keep laundry/maintenance visible after
room task completion. Never infer stock returns from a task or checkout status.

## Development verification

Run `npm run build` followed by
`node scripts/verify-housekeeping-inventory.mjs --development` against an
explicitly approved development `DIRECT_URL`. The verifier applies migrations
inside its own synthetic schema, checks foreign-key isolation, exercises real
service concurrency and rollback, and removes only that schema. It does not
reset operational data. Deployment still requires the new migration and the
approved disposable-development reset/reseed before inventory use.
