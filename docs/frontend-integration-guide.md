# Frontend Integration Guide — Booking Payments, Extras, Housekeeping, and Materials

This guide covers the revised booking-payment flow, booking extras, Milestone
19 housekeeping, and Milestone 20 housekeeping-material contracts for both
frontend applications:

- **Public booking frontend:** customers discover and select extras, submit
  checkout and payment proof, and view the saved booking.
- **Admin/staff frontend:** authorized staff manage the extras catalog, review
  initial booking requests and remaining-balance proofs, and operate
  housekeeping and material inventory workflows.

Swagger at `<backend-base-url>/api/v1/docs` defines the exact generated request
and response schemas. This guide explains the workflow rules that the frontend
must preserve.

## Scope and foundation

The backend implementation is complete. The frontend must integrate the
revised full-payment/downpayment flow, optional priced extras, payment review,
and booking-detail contracts into the existing quote and checkout screens.

Use the configured backend base URL and API prefix (`/api/v1` by default). Do
not hard-code an environment URL in the frontend bundle.

Shared rules for both applications:

- Money is returned and submitted as decimal strings with two fractional digits;
  do not use JavaScript numbers as the API contract.
- Dates are `YYYY-MM-DD`. Clock values are `HH:mm` in `Asia/Manila`.
- Send only fields documented by Swagger. Unknown fields are rejected.
- Handle `400` validation errors, `401` expired sessions, `403` permissions,
  `404` missing records, `409` conflicts, `410` retired creation routes, and
  `429` throttling explicitly.
- Quotes are advisory and create no reservation or inventory hold. Checkout
  recalculates price, availability, and extras transactionally. A successful
  proof submission creates a held `BookingPaymentRequest`; the reservation is
  created only after staff approval.
- The server is the only pricing authority. Never submit a client-calculated
  extra price or subtotal.

The public app uses unauthenticated routes. The admin app uses the existing
staff login/refresh flow, sends browser credentials for the refresh cookie, and
keeps the short-lived access token in memory. Hide controls without the required
permission, but still handle a server `403` because permissions can change.

## Extras data model

### Catalog definition

Public discovery returns active catalog entries with these fields:

```json
{
  "id": "b9271c63-36dc-4c1e-adc6-27d58b019ba8",
  "name": "Early Check-in",
  "slug": "early-check-in",
  "description": "Arrive from 10:00 instead of the standard overnight check-in time.",
  "applicablePackageTypes": ["OVERNIGHT"],
  "pricingMode": "FLAT",
  "price": "500.00",
  "maxQuantity": null,
  "effect": "EARLY_CHECK_IN",
  "earlyCheckInTime": "10:00"
}
```

The supported values are:

| Field                    | Values and behavior                                            |
| ------------------------ | -------------------------------------------------------------- |
| `applicablePackageTypes` | `DAY_TOUR`, `OVERNIGHT`, or both                               |
| `pricingMode`            | `FLAT`, `PER_GUEST`, `PER_NIGHT`, `PER_QUANTITY`               |
| `effect`                 | `NONE` or `EARLY_CHECK_IN`                                     |
| `maxQuantity`            | Required only for `PER_QUANTITY`; a positive integer up to 100 |
| `earlyCheckInTime`       | Required only for `EARLY_CHECK_IN`; `HH:mm`                    |

Quantity rules:

- `FLAT`: omit `quantity`; the server uses quantity `1`.
- `PER_GUEST`: omit `quantity`; the server uses the booking guest count.
- `PER_NIGHT`: omit `quantity`; the server uses the overnight night count.
- `PER_QUANTITY`: send a positive integer `quantity` no greater than
  `maxQuantity`.

Only one schedule-changing extra may be selected per booking. The backend
rejects conflicting schedule effects instead of choosing an order on the
frontend.

The initial catalog is:

- **Early Check-in:** PHP 500 flat, overnight only, effective arrival `10:00`,
  fixed quantity one.
- **Corkage:** PHP 500 per quantity, available for day-tour and overnight,
  maximum quantity `10`.

Do not hard-code catalog IDs. Discover the current active rows and use their
IDs; staff may change names, prices, applicability, status, and supported
configuration for future bookings.

### Historical snapshots

The quote, payment request, and approved reservation return immutable extra line
snapshots. A snapshot contains:

```json
{
  "id": "b9271c63-36dc-4c1e-adc6-27d58b019ba8",
  "name": "Early Check-in",
  "pricingMode": "FLAT",
  "unitPrice": "500.00",
  "quantity": 1,
  "subtotal": "500.00",
  "effect": "EARLY_CHECK_IN",
  "earlyCheckInTime": "10:00"
}
```

Render saved bookings from these snapshot lines, not from a live catalog lookup.
Catalog edits must never rewrite an existing payment request or reservation.

## Public booking frontend

### 1. Discover selectable extras

Call:

```http
GET /api/v1/public/booking-extras?packageType=DAY_TOUR
GET /api/v1/public/booking-extras?packageType=OVERNIGHT
```

The response is `{ "data": [...] }` and contains active extras applicable to
the requested package type. A package selector should refresh this list when
the package type changes. Show `description`, `price`, and the quantity control
appropriate for `pricingMode`.

### 2. Include selections in the quote

Call:

```http
POST /api/v1/public/reservations/quote
Content-Type: application/json
```

Request shape:

```json
{
  "packageId": "a909eb13-c9a5-40b3-9d59-e6ef42c1ef38",
  "startDate": "2026-09-10",
  "endDate": "2026-09-13",
  "guestCount": 8,
  "selectedExtras": [
    { "extraId": "b9271c63-36dc-4c1e-adc6-27d58b019ba8" },
    { "extraId": "c9271c63-36dc-4c1e-adc6-27d58b019ba8", "quantity": 2 }
  ]
}
```

`endDate` is required for overnight bookings and omitted for day tours. Each
extra ID may appear only once. Send `quantity` only for `PER_QUANTITY` extras.
Use an empty array when no extras are selected.

Read these quote response fields:

```json
{
  "extras": [
    {
      "id": "b9271c63-36dc-4c1e-adc6-27d58b019ba8",
      "name": "Early Check-in",
      "pricingMode": "FLAT",
      "unitPrice": "500.00",
      "quantity": 1,
      "subtotal": "500.00",
      "effect": "EARLY_CHECK_IN",
      "earlyCheckInTime": "10:00"
    }
  ],
  "pricing": {
    "packageSubtotal": "37500.00",
    "entranceSubtotal": "0.00",
    "extrasSubtotal": "500.00",
    "totalAmount": "38000.00"
  },
  "schedule": {
    "checkInTime": "10:00",
    "checkOutTime": "12:00",
    "timezone": "Asia/Manila",
    "scheduledCheckInAt": "2026-09-10T02:00:00.000Z",
    "scheduledCheckOutAt": "2026-09-13T04:00:00.000Z"
  },
  "payment": {
    "fullPaymentRequired": false,
    "downpaymentPercentage": 50,
    "fullAmount": "38000.00",
    "requiredAmount": "19000.00"
  }
}
```

Display the server-returned `extras` lines and `pricing.extrasSubtotal`. Offer
`FULL` using `payment.fullAmount` or `DOWNPAYMENT` using the configured
`payment.downpaymentPercentage` and `payment.requiredAmount`; do not recalculate
either amount from the catalog. For Early Check-in, display the returned saved
`schedule.checkInTime` rather than interpreting the effect on the client.

If a quote is no longer available at submission time, refresh the quote and ask
the customer to review the changed total or availability.

### 3. Submit checkout and payment proof together

New bookings use one multipart request:

```http
POST /api/v1/public/booking-payment-requests
Content-Type: multipart/form-data
```

Include the normal booking/contact fields plus:

| Field               | Requirement                                                                       |
| ------------------- | --------------------------------------------------------------------------------- |
| `selectedExtras`    | JSON text containing the same `[{ extraId, quantity? }]` array used for the quote |
| `quotedTotalAmount` | The quote’s total, as a two-decimal string                                        |
| `paymentOption`     | `FULL` or `DOWNPAYMENT`                                                           |
| `amount`            | The exact server-required initial amount for the selected option                  |
| `method`            | `CASH`, `BANK_TRANSFER`, `E_WALLET`, `CARD`, or `OTHER`                           |
| `externalReference` | Required for online methods; optional for cash                                    |
| `idempotencyKey`    | New UUID for this exact submission                                                |
| `file`              | Exactly one private JPEG, PNG, or WebP proof image, at most 5 MB                  |

The other fields are `packageId`, `startDate`, optional overnight `endDate`,
`guestCount`, `firstName`, `lastName`, `email`, `phone`, optional
`specialRequests`, and optional `externalReference`.

Multipart checkout accepts up to 16 text fields plus one proof file, covering
overnight dates, extras, payment option, special requests, and transaction
reference together. For backward compatibility, omitting `selectedExtras`
defaults to an empty selection and omitting `paymentOption` defaults to `FULL`.

The server recalculates the catalog selection, total, and required initial
amount. Keep the same
`idempotencyKey` only when retrying the identical booking, extras, amounts, and
proof file. A changed extra or quantity requires a new quote and new key.
Never call the retired unpaid creation route first; it returns `410 Gone`.

The successful response includes `paymentOption`, `downpaymentPercentage`,
`requiredInitialAmount`, `booking.extras`, `booking.pricing.extrasSubtotal`,
`booking.pricing.totalAmount`, and the saved `booking.schedule`.

### 4. Show payment-request state

Use the returned `reference` and the lookup route:

```http
POST /api/v1/public/booking-payment-requests/lookup
Content-Type: application/json
```

```json
{
  "reference": "PAYREQ-A1B2C3D4E5F60708",
  "email": "customer@example.com"
}
```

Handle the statuses independently:

- `PENDING_REVIEW`: `inventoryHeld` is `true`; staff review is pending.
- `REQUIRES_RECONCILIATION`: `inventoryHeld` is `false`; show that price,
  amount, or availability conflicted. Do not promise a booking or automatic
  refund.
- `APPROVED`: the hold was converted to a `CONFIRMED` reservation; use
  `bookingReference` to open the saved reservation details. The reservation
  payment state is `PAID` for `FULL` or `PARTIALLY_PAID` for `DOWNPAYMENT`.
- `REJECTED`: the initial hold has been released. Show the returned reason and
  let the customer resubmit with a fresh proof and idempotency key.

The proof URL is private and expires after five minutes. Do not persist or
expose it as a permanent public URL.

For approved bookings, use:

```http
POST /api/v1/public/reservations/lookup
```

with `bookingReference` and normalized `email`. Render the saved `extras`,
`pricing.extrasSubtotal`, and schedule from that response.

### Settle the remaining balance

Customers who chose `DOWNPAYMENT` may submit the remaining balance online or
pay at the front desk. An online proof must equal the entire current
`paymentSummary.balanceDue`; partial online submissions are rejected. A
rejected later proof does not release the confirmed reservation; the customer
may submit a replacement proof.

Submit an online balance proof with:

```http
POST /api/v1/public/reservations/payment-submissions
Content-Type: multipart/form-data
```

Include exactly one proof image (`JPEG`, `PNG`, or `WebP`, at most 5 MB) and:

```text
bookingReference   MUNI-... reference for the confirmed reservation
email              normalized booking contact email
amount             exact outstanding balance, as a two-decimal string
method             CASH, BANK_TRANSFER, E_WALLET, CARD, or OTHER
externalReference  required for non-CASH methods
idempotencyKey     optional UUID; reuse only for an identical retry
```

Use the customer lookup route to display the proof history and current
statuses:

```http
POST /api/v1/public/reservations/payment-submissions/lookup
```

with `{ "bookingReference": "MUNI-...", "email": "customer@example.com" }`.
The response contains `submissions` with `PENDING`, `APPROVED`, `REJECTED`, or
`SUPERSEDED` status, the rejection reason, and a short-lived proof URL.

Do not create a second submission for a network retry with the same
`idempotencyKey`. Use a new key and new proof when replacing a rejected proof.

## Admin/staff frontend

### Authentication and permissions

Use the existing staff session flow (`/auth/login`, `/auth/refresh`, and
`/auth/logout`) with browser credentials. Booking extras use these permissions:

- `booking-extras:read` — list and view catalog entries.
- `booking-extras:create` — create catalog entries.
- `booking-extras:update` — edit entries, including active/inactive status.
- `payments:review` — list, inspect, approve, or reject new payment requests.
- `payments:create` — record front-desk cash or staff-recorded online payments.
- `reservations:read` — view the saved reservation after approval.
- `reservations:update` — record or decline validated arrival additions.

Catalog mutations are audited by the backend. Do not expose audit actor data in
the public frontend.

### Manage the extras catalog

Catalog routes:

```http
GET   /api/v1/booking-extras?status=ACTIVE&packageType=OVERNIGHT&page=1&limit=20
GET   /api/v1/booking-extras/:id
POST  /api/v1/booking-extras
PATCH /api/v1/booking-extras/:id
```

The staff list supports optional `search`, `status`, `packageType`, `page`, and
`limit`. Create/update fields are:

```json
{
  "name": "Corkage",
  "slug": "corkage",
  "description": "Outside drinks fee",
  "status": "ACTIVE",
  "applicablePackageTypes": ["DAY_TOUR", "OVERNIGHT"],
  "pricingMode": "PER_QUANTITY",
  "price": "500.00",
  "maxQuantity": 10,
  "effect": "NONE",
  "earlyCheckInTime": null
}
```

The backend rejects invalid combinations. In particular, `maxQuantity` is only
valid for `PER_QUANTITY`; `EARLY_CHECK_IN` must be overnight-only and must have
an earlier valid `earlyCheckInTime`; other effects must not send a time. Repricing
or inactivating an item affects new quotes only.

### Review payment requests containing extras

Use:

```http
GET  /api/v1/booking-payment-requests?status=PENDING_REVIEW&page=1&limit=20
GET  /api/v1/booking-payment-requests/:id
POST /api/v1/booking-payment-requests/:id/approve
POST /api/v1/booking-payment-requests/:id/reject
```

The detail and queue responses include the saved booking snapshot, including
`booking.extras`, `booking.pricing.extrasSubtotal`, the full total, and the
effective schedule. Staff should review the saved lines and proof, not resolve
the extra IDs against the current catalog.

- Approve only an eligible `PENDING_REVIEW` request with a valid hold. Approval
  creates the confirmed reservation and posts the exact full/downpayment
  amount, plus immutable reservation-extra rows.
- `REQUIRES_RECONCILIATION` cannot be approved directly.
- Reject with `{ "reason": "..." }`; rejection releases the request hold and
  preserves the evidence.
- Repeating an identical approve/reject action returns the original result.
  Opposing or changed action details return `409`.

After approval, `GET /api/v1/reservations/:id` and public reservation lookup
continue to return the saved extra snapshots and `extrasSubtotal`. Do not offer
catalog-based edits to those historical lines; post-booking extra adjustments,
waivers, substitutions, and refunds remain outside this payment milestone.

### Review remaining-balance proofs

Staff with `payments:review` review balance submissions separately from initial
booking payment requests:

```http
GET  /api/v1/payment-submissions?status=PENDING&page=1&limit=20
GET  /api/v1/payment-submissions/:id
POST /api/v1/payment-submissions/:id/approve
POST /api/v1/payment-submissions/:id/reject
```

The list supports `PENDING`, `APPROVED`, `REJECTED`, and `SUPERSEDED` status
filters. Review responses include the reservation reference/contact summary,
submitted amount and method, external reference, proof URL, reviewer, review
timestamp, rejection reason, and the created `paymentId` after approval.

Approve only a pending proof whose amount is valid for the current reservation
balance. Reject with `{ "reason": "..." }`; the rejection is retained in
history and does not release a confirmed reservation. Repeating the same
review action is idempotent; an already-reviewed submission cannot be changed
with different action details.

### Record arrival additions

Staff validates these requests in person. There is no customer-facing pending
charge workflow:

```http
GET  /api/v1/reservations/:id/additional-charges
POST /api/v1/reservations/:id/additional-charges
POST /api/v1/reservations/:id/additional-charges/decline
POST /api/v1/reservations/:id/payments
```

The add route creates an approved immutable charge immediately. A decline only
adds an audit event with the requested details and reason. Pay an accepted
charge with `purpose: "RESERVATION_ADDITIONAL"` and its `additionalChargeId`.
Payment history separates original reservation charges from arrival additions.

### Equipment rental payments

Equipment rental issuance is payment-first. The staff workflow prepares the
rental, submits the required payment, and releases the equipment only after the
payment succeeds. Rental money is a separate transaction and does not reduce
the reservation balance. In centralized payment history, identify these rows
with `purpose: "EQUIPMENT_RENTAL"` and the `equipmentRentalId`; do not display
them as booking or additional-charge payments.

## Error and retry behavior

The most important extras-specific failures are:

| Status | Meaning                                                                                          | Frontend action                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `400`  | Duplicate extra, invalid quantity, malformed selection, or invalid catalog configuration         | Correct the request or form fields                                                                          |
| `409`  | Extra became inactive/inapplicable, quote/amount changed, inventory conflict, or action conflict | Refresh authoritative data; do not silently reuse the old total                                             |
| `410`  | Attempted use of a retired unpaid reservation-creation route                                      | Use combined checkout/payment-proof submission                                                              |
| `429`  | Public lookup, quote, or submission throttled                                                    | Respect retry/backoff and preserve the user’s form state                                                    |
| `503`  | Private proof access/storage failure                                                             | Show a retryable service error; do not create a second request with a new key unless the submission changed |

Never treat a quote as a hold, never show a reconciliation request as booked,
and never replace a saved snapshot with live catalog data.

## Booking-payment and extras integration checklist

Public booking frontend:

- [ ] Discover active extras by package type; do not hard-code IDs.
- [ ] Render pricing-mode-specific quantity controls and validate locally.
- [ ] Send the same `selectedExtras` selection to quote and multipart checkout.
- [ ] Render authoritative extra lines, `extrasSubtotal`, total, and saved schedule.
- [ ] Keep idempotency keys stable only for identical retries.
- [ ] Handle all four payment-request statuses and private proof expiry.
- [ ] Offer `FULL` and `DOWNPAYMENT` using the quote's authoritative amounts.
- [ ] Require exact outstanding balance for online balance proofs; allow
      front-desk cash entries according to staff policy.
- [ ] Provide public balance-proof submission/history and staff
      `payment-submissions` review queues.
- [ ] Show original reservation charges separately from approved arrival
      additions and equipment-rental payments.
- [ ] Show saved extra snapshots after approval.

Admin/staff frontend:

- [ ] Gate catalog controls by `booking-extras:*` permissions.
- [ ] Support catalog list, create, view, update, activation, and inactivation.
- [ ] Gate payment review by `payments:review` and show saved extra snapshots.
- [ ] Review remaining-balance proofs through the `payment-submissions` queue;
      require rejection reasons and preserve proof history.
- [ ] Record front-desk payments with the correct payment purpose and reference
      for staff-recorded online payments.
- [ ] Release equipment only after its `EQUIPMENT_RENTAL` payment succeeds.
- [ ] Prevent approval of reconciliation requests and require rejection reasons.
- [ ] Show historical extras from reservation/payment snapshots, not live catalog rows.

Out of scope for this milestone: scarce-inventory extras, quotas, coupons,
tax/service-charge automation, bundles, extra dependencies, and post-booking
extra adjustments or refunds.

## Accommodation type creation with optional units

Staff with `accommodations:create` may create a type and its initial physical
units atomically through `POST /api/v1/accommodation-types`:

```json
{
  "name": "Deluxe Room",
  "maxGuests": 4,
  "status": "ACTIVE",
  "amenityIds": [],
  "unitGeneration": { "count": 5, "codePrefix": "DLX" }
}
```

`unitGeneration` is optional. When present, `count` is 1–100 and the prefix is
normalized to uppercase. The response adds `generatedUnits`, ordered as
`PREFIX-01`, `PREFIX-02`, and so on; generated names are `<type name> 1`,
`<type name> 2`, and so on. A type-only request returns `generatedUnits: []`.

An `ACTIVE` type must include `unitGeneration`; generated units are active.
Validation or a `409` code/name conflict means the complete request rolled back,
so the frontend must not assume that the type or any units were saved.
Existing list, detail, public catalog, and separate manual unit routes are
unchanged. Renaming a type does not rename existing units.

## Housekeeping and unit readiness

Staff accommodation-unit responses now include `housekeepingStatus` and an
optional `housekeepingTask` summary. The values are:

- `CLEAN`: no open housekeeping task exists.
- `DIRTY`: a pending housekeeping task exists.
- `CLEANING`: a task is in progress.

Housekeeping is separate from the unit catalog `status`. A unit marked
`MAINTENANCE` remains unavailable independently; maintenance does not create a
housekeeping task automatically.

Checkout creates one unassigned turnover task for each released occupied unit.
Authorized staff can also create manual tasks for spills, refreshes, or
re-cleaning. Tasks are not assigned automatically: a staff member claims work,
or a manager assigns it.

The staff housekeeping API is:

```http
GET   /api/v1/housekeeping/tasks
GET   /api/v1/housekeeping/tasks/:id
POST  /api/v1/housekeeping/tasks
POST  /api/v1/housekeeping/tasks/:id/claim
PATCH /api/v1/housekeeping/tasks/:id/assignee
POST  /api/v1/housekeeping/tasks/:id/start
POST  /api/v1/housekeeping/tasks/:id/complete
POST  /api/v1/housekeeping/tasks/:id/cancel
```

Use `housekeeping:read`, `housekeeping:create`, `housekeeping:update`,
`housekeeping:assign`, and `housekeeping:cancel` to gate controls. Task
transitions are `PENDING → IN_PROGRESS → COMPLETED`; open tasks may be
cancelled with a reason. A unit with an open task remains visible in quotes,
holds, and future assignments, but check-in returns the `UNIT_NOT_CLEAN`
blocker until the task is completed or cancelled.

### Increasing the physical-unit total

Staff with `accommodations:update` may increase an existing type's total through
`PATCH /api/v1/accommodation-types/:id`:

```json
{
  "unitProvisioning": { "targetCount": 5, "codePrefix": "DLX" }
}
```

`targetCount` is the desired total number of associated unit records across all
statuses. The backend locks and re-reads the type before comparing the target,
so repeating an already-applied request creates no additional units. A higher
target creates only the missing difference and returns those records in ordered
`generatedUnits`. A target equal to the current total returns
`generatedUnits: []`.

A lower target returns `409 Conflict` without updating the type or any units.
The frontend must explain that units may have booking, availability,
maintenance, or audit history and must be managed manually. It must then retain
or reload the authoritative `unitCount`; deactivating a unit changes
`activeUnitCount`, not the total `unitCount`.

The update response has the normal accommodation-type fields plus
`generatedUnits`, using the same generated-unit shape as creation. Existing
units are never renamed or otherwise modified by provisioning.

### Permanently deleting a physical unit

Staff with `accommodations:update` may call
`DELETE /api/v1/accommodation-units/:id` for an inactive unit that has no
reservation assignments or active occupancy. The endpoint returns `204 No
Content` and records an audit event. Active units must be deactivated first;
units with reservation history or current occupancy cannot be permanently
deleted and return a conflict so historical inventory remains intact.

## Housekeeping materials inventory

The staff application may track two material kinds: `CONSUMABLE` and `LINEN`.
Material quantities and movement quantities are decimal strings with up to
three fractional digits. Each material has a SKU, name, unit of measure,
low-stock threshold, current on-hand quantity, and derived `stockState`:
`IN_STOCK`, `LOW_STOCK`, or `OUT_OF_STOCK`.

Material catalog routes are:

```http
GET   /api/v1/housekeeping/materials
GET   /api/v1/housekeeping/materials/:id
POST  /api/v1/housekeeping/materials
PATCH /api/v1/housekeeping/materials/:id
```

Stock is changed only through immutable batch movements:

```http
GET  /api/v1/housekeeping/material-movements
GET  /api/v1/housekeeping/material-movements/:id
POST /api/v1/housekeeping/material-movements/stock-in
POST /api/v1/housekeeping/material-movements/issue
POST /api/v1/housekeeping/material-movements/return
POST /api/v1/housekeeping/material-movements/adjustment
```

`ISSUE` removes stock for housekeeping use and may include an optional
`housekeepingTaskId`. `RETURN_TO_STOCK` adds unused consumables or clean linens
back to inventory and must reference the original issue movement; its quantity
cannot exceed the remaining unreturned issue quantity. Adjustments require a
reason and are manager-controlled. Completing a housekeeping task never
automatically issues supplies and does not require a material movement.

Use `housekeeping-inventory:read`, `housekeeping-inventory:manage`,
`housekeeping-inventory:stock-in`, `housekeeping-inventory:issue`,
`housekeeping-inventory:return`, and `housekeeping-inventory:adjust` to gate
controls. `SUPERADMIN`, `ADMIN`, and `MANAGER` have full access. The
`HOUSEKEEPING` role can read, issue, and return stock. Front desk has no
housekeeping inventory permission.

Movement creation requires an `idempotencyKey`. Exact retries return the
original movement; reusing a key with different details returns `409 Conflict`.
Insufficient stock, inactive materials, duplicate lines, invalid return
quantities, and negative balances also return conflicts or validation errors.
