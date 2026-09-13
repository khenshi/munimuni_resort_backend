# Equipment Rental Configuration: Frontend Transition

Parts 1a/1b provide configuration and foundations. Part 2 exposes combined
issuance/payment and read APIs; return/charge/extension actions remain pending.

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
Return/charge/extension APIs are not yet available: coordinate their completion
and database verification before an operational frontend/backend rollout.
