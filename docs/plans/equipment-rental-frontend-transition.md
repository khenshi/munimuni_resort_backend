# Equipment Rental Configuration: Frontend Transition

Parts 1a/1b provide configuration and foundations. Part 2 exposes combined
issuance/payment and read APIs; Part 3 adds full returns, charges, payments/voids
and timed extensions. Staff list/queue APIs remain pending.

GET/PATCH `/api/v1/settings` adds rentalOpeningTime and rentalCutoffTime in
HH:mm Philippine time (Asia/Manila), default 06:00 and 17:00. Existing settings
read/update permissions apply. Opening must be strictly before cutoff, including
partial updates validated against stored values. Show these as equipment rental
hours, separate from stay arrival/departure times.

Existing equipment type APIs add pricingMode PER_INTERVAL and nullable
rentalIntervalMinutes. To configure PHP 50 per 3 minutes, send:

```json
{
  "isRentable": true,
  "rentalPrice": "50.00",
  "pricingMode": "PER_INTERVAL",
  "rentalIntervalMinutes": 3
}
```

Minutes must be whole numbers from 1 to 1440. Equipment management permissions
remain unchanged. Partial rate edits are supported; switching away from
PER_INTERVAL clears the saved interval, and non-interval requests must not send
non-null minutes. PER_HOUR remains a price per hour; PER_USE remains per use,
and PER_DAY is intended for the same-day rental window in the upcoming workflow.
For these existing modes rentalIntervalMinutes is null. Money responses remain
strings. Existing clients must accept the new enum value and response field.

Apply the migration only in the authorized rollout environment before
running the changed backend. Rental capacity is non-binding; Part 2 rechecks inventory at issuance and
enforces independent rental checkout blockers.

## Combined paid issuance and immediate capacity

GET `/api/v1/equipment-rentals/availability/:equipmentTypeId` requires rentals:read.
It returns the catalog rate, physical availableQuantity, opening/cutoff clocks,
withinOperatingHours and rentable. Show capacity only as an estimate; disable
issuance when outside hours or not rentable. PER_HOUR resolves to 60 interval
minutes in this rate response; type catalog interval metadata remains null.

POST `/api/v1/equipment-rentals` requires rentals:issue AND rentals:payments.
Staff must verify actual received payment before submitting. Example:

```json
{
  "reservationId": "a397bdf8-32ec-4d98-a6a8-48d93564934c",
  "equipmentTypeId": "a909eb13-c9a5-40b3-9d59-e6ef42c1ef38",
  "quantity": 1,
  "blocks": 2,
  "equipmentAssetIds": [],
  "expectedRate": { "pricingMode": "PER_INTERVAL", "price": "50.00", "intervalMinutes": 3 },
  "payment": { "amount": "100.00", "method": "CASH" },
  "idempotencyKey": "d629857b-f83f-4a26-83c4-8da9ca947dc2"
}
```

This buys two 3-minute blocks for one item, fully prepaid. PER_DAY/PER_USE use
one block and end at the saved same-day cutoff. No purchased block may cross
closing. Omit/empty asset IDs for automatic individual assignment; explicit IDs
must be unique and match quantity. Quantity-tracked equipment cannot select IDs.
The API sets issuance/payment times; unknown fields and client verification flags
are rejected. Non-cash payments may carry an externalReference.

Persist the request key and identical details across network retries. Success
returns 201 and the rental, assigned assets, charges, payments, saved rate and
independent balance. On 409 refresh stay/rate/capacity and review actual funds
with staff before starting a changed operation; no refund automation is provided.
GET `/api/v1/equipment-rentals/:id` retrieves this record using rentals:read.

Equipment stock adds rented; available now excludes issued rentals separately
from unavailable maintenance stock. Operational AVAILABLE asset status alone
must not be treated as proof that the item is free to rent.

Stay readiness/check-out can now report RENTAL_ITEMS_OUTSTANDING or
RENTAL_PAYMENT_DUE. Guide staff to clear the rental, not to add the amount to
booking payments. Equipment is never automatically returned at closing.
Part 3 provides return/charge/extension APIs below. Coordinate migrations and
live database verification before operational frontend/backend rollout.

## Returns, charges and financial corrections

All action requests require a UUID idempotencyKey. Keep the same key and identical
payload for retries; changed payload/actor with a used key conflicts. Responses
return the current rental detail, preserving original action timestamps/history.
No action accepts client attendance/payment/void timestamps.

POST `/:id/return` (rentals:return, 200) returns the full rental. Individual
rentals require assetConditions with one equipmentAssetId/condition for every
assigned item. Conditions are NEW/GOOD/FAIR/POOR/DAMAGED. Quantity rentals send
no asset list and may specify damagedQuantity (0 through issued quantity).
Optional note is saved with the assessment. Example individual return:

```json
{
  "assetConditions": [{ "equipmentAssetId": "61532103-f237-4b09-883f-04c20d969e27", "condition": "GOOD" }],
  "idempotencyKey": "d629857b-f83f-4a26-83c4-8da9ca947dc2"
}
```

Partial returns are rejected; there is no quantity-to-return field. Returns can
be recorded after closing, but must represent actual collection. Damaged items
become unavailable; a type with no usable stock is deactivated. The response
adds returnedByUserId and returnAssessment. Return does not clear rental debt.

POST `/:id/charges` (rentals:charges, 201) sends amount, reason and request key.
Staff assess late/damage amounts; no fee is calculated automatically. Charges
persist independently of return and booking balances. There is no charge-void,
automatic refund or loss/write-off endpoint.

POST `/:id/payments` (rentals:payments, 201) sends amount, method, optional
externalReference and request key. Amount must equal the full remaining rental
balance. Staff attest receipt; partial, over- and zero-due payments reject.

POST `/:id/payments/:paymentId/void` (rentals:void-payment, 200) sends reason and
request key. This corrects an erroneous ledger entry, retains void metadata and
restores rental debt. It does not refund funds, release equipment or remove the
purchased time. The response adds voidedByUserId and voidReason to payments.
New charge/payment/void actions require the linked stay to remain CHECKED_IN;
settlement can occur after equipment hours. Clear both inventory and debt before
calling stay checkout, which rechecks both atomically.

## Prepaid timed extensions

POST `/:id/extensions` (rentals:issue AND rentals:payments, 201) sends blocks,
expectedDueAt, expectedRate, payment and request key. For example, one more block:

```json
{
  "blocks": 1,
  "expectedDueAt": "2026-09-13T08:03:00.000Z",
  "expectedRate": { "price": "50.00", "pricingMode": "PER_INTERVAL", "intervalMinutes": 3 },
  "payment": { "amount": "50.00", "method": "CASH" },
  "idempotencyKey": "d629857b-f83f-4a26-83c4-8da9ca947dc2"
}
```

Purchase before the current due time; the new block starts at that due time,
not at submission time. The rental must be ISSUED and settled, the stay checked
in, and rate/due time current. Only timed rates qualify. The whole purchase must
fit the saved/current hours on the same date; extending closing settings later
does not move an existing rental's saved cutoff. Daily/per-use rentals cannot
extend. Refresh and have staff review payment after a conflict before changing
an operation. Extensions atomically record charge/payment and the new due time.

## Staff queues

GET `/api/v1/equipment-rentals` requires rentals:read and returns data (the same
rental detail shape) plus pagination {page, limit, total, totalPages}.

- Active equipment: `?status=ISSUED`.
- Collect overdue equipment: `?overdue=true`.
- Active equipment still within paid time: `?overdue=false`.
- Returned history: `?status=RETURNED`; omit status for all rental history.
- Rentals linked to a stay: `?reservationId=<uuid>`.

Combine equipmentTypeId, search (rental reference or saved equipment name),
from/to (`YYYY-MM-DD`, inclusive saved Manila service dates) and page/limit.
Defaults are page 1/limit 20, maximum limit 100. Reversed dates, invalid booleans
and RETURNED combined with either overdue value return 400. All filters apply
before counting/pagination. Rows sort newest issuance first, with id as tie-break.
At the exact paid dueAt an unreturned rental enters the overdue queue, even
before closing. It remains owned until staff records actual collection; returned
history retains unpaid rental charges. Refresh queues after actions and while
monitoring time; queue reads create no holds or automated returns.

## Rollout verification

Before rollout, apply the three rental migrations in a designated nonproduction
database and verify real PostgreSQL constraints/locking: competing issuances,
return versus extension, action retries, inventory edits versus rental ownership,
and checkout versus unpaid/outstanding rentals. Test default/custom permission
grants and saved-rate/window behavior after owner edits. Confirm Manila opening,
paid due and closing boundaries with actual equipment collection. Automated tests
mock persistence and do not establish live database concurrency behavior.
Migration application, deployment and production data changes remain separate.
