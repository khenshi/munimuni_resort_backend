# Frontend Integration Guide

This guide is the handoff for the customer booking frontend and authenticated
staff frontend. Swagger defines the exact request and response schemas. This
document defines workflow behavior, sequencing, permissions, retry behavior, and
release requirements that are not fully represented by OpenAPI.

## Integration status

The frontend-facing backend contract is complete through Milestone 17. Booking
extras were the only remaining frontend integration item; catalog discovery,
selection, authoritative pricing, payment-review state, reservation snapshots,
and saved early-check-in schedules are now documented and implemented here.
Remaining work in this guide is release coordination and non-production
verification, not an unimplemented frontend API contract.

## Sources of truth

- Swagger UI: `<deployed-backend-base-url>/api/v1/docs` when enabled.
- Use the deployed backend environment as the integration target. Running the
  backend locally is not required for frontend development.
- Backend maintainers can generate a local OpenAPI file with `npm run build`,
  then `npm run swagger:generate`; this is optional for frontend developers.
- API prefix: `api/v1` by default; use the configured prefix in deployed environments.
- [Payment-first transition](plans/archives/payment-first-frontend-transition.md)
- [Stay workflow transition](plans/archives/stay-workflow-frontend-transition.md)
- [Equipment rental transition](plans/archives/equipment-rental-frontend-transition.md)

Do not infer behavior from old frontend flows, old screenshots, or deprecated
request types. When this guide and Swagger disagree, report the mismatch before
shipping and treat the runtime API contract as authoritative.
## Shared API rules

- Use the backend base URL configured for the environment. Do not hard-code a
  production URL in the application bundle.
- Use `Content-Type: application/json` for JSON requests and
  `multipart/form-data` for booking payment proof submission.
- Enable credentials for browser requests. Refresh tokens use an `HttpOnly`
  cookie and are never available to frontend JavaScript.
- Keep staff access JWTs in memory. Access tokens are short-lived; call refresh
  on expiry and retry the original request once after a successful refresh.
- On password change, discard the access token and return to login because all
  refresh sessions are revoked.
- Money values are decimal strings, not JavaScript numbers. Parse only for
  display or calculations and preserve the server value when submitting it back.
- Server timestamps are ISO UTC strings. Display them in `Asia/Manila` unless a
  screen explicitly needs a raw timestamp.
- Configuration and schedule clock values use `HH:mm` in `Asia/Manila`.
- Treat nullable fields as meaningful states. In particular,
  `deposit.paymentDeadline: null` is expected for fully paid new bookings.
- Unknown request fields are rejected. Send only fields documented by Swagger.
- API errors use the common shape with `statusCode`, `message`, and optional
  validation `errors`. Handle `400`, `401`, `403`, `404`, `409`, `410`, `429`,
  and `503` explicitly.
- A `409` means the server rejected the attempted state transition or detected
  a current conflict. Refresh the relevant resource before offering a changed
  action.
- Do not use client timestamps, client attendance flags, client payment
  verification flags, or client-generated audit data.

## Staff authentication

Use these routes:

- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/logout-all`
- `POST /api/v1/auth/change-password`
- `GET /api/v1/auth/me`
- `PATCH /api/v1/auth/me`

Login and refresh return an access JWT and set or rotate the refresh cookie.
Browser requests must include credentials. A request with an expired access
JWT should refresh once, then retry once. If refresh fails, clear staff session
state and show login.

Permission keys are returned by the staff identity and role APIs. Hide actions
for which the user lacks permission, but still handle `403` because permissions
can change while the application is open.

Important permissions used by the workflows below include:

- `payments:review` for booking payment-proof approval and rejection.
- `reservations:read`, `reservations:check-in`, and `reservations:check-out`
  for stay operations.
- `guests:update` for authorized guest corrections.
- `payments:create` for reservation ledger payments.
- `rentals:read`, `rentals:issue`, `rentals:return`, `rentals:charges`,
  `rentals:payments`, and `rentals:void-payment` for equipment operations.

A capability in the UI is not a substitute for the server permission check.

## Reservation refunds

Reservation payment refunds are supported as staff-recorded financial actions.
They are not automatic when a reservation is cancelled, rejected, or checked
out. Refunds remain possible after cancellation when refundable payment money
exists.

Record a full or partial refund with:

`POST /api/v1/payments/:paymentId/refunds`

This requires `payments:refund`. The JSON body is:

- `amount`: positive decimal string with exactly two fractional digits
- `method`: `CASH`, `BANK_TRANSFER`, `E_WALLET`, `CARD`, or `OTHER`
- optional `externalReference`
- required nonempty `reason`
- `refundedAt`: ISO timestamp, not more than five minutes in the future
- optional UUID `idempotencyKey`

The refund cannot exceed the remaining refundable amount for that payment.
Multiple partial refunds are allowed. The response returns the updated payment
and reservation `paymentSummary`, where `refundedAmount` includes active refunds
and the payment state can become `REFUNDED`.

Refunds and payments are immutable. Do not edit or delete them. To correct an
incorrect refund, use:

`POST /api/v1/payment-refunds/:refundId/void`

This requires `payments:void` and a nonempty `reason`. Voiding a refund restores
the balance without deleting the original refund history. A payment with an
active refund cannot itself be voided until its refund is voided.

The frontend must not treat a refund as rental credit, must not add refund money
to the reservation ledger as a new payment, and must show the staff-entered
reason and recorded timestamps from the response.

## Customer booking flow

### 1. Quote

Discover currently selectable extras with:

`GET /api/v1/public/booking-extras?packageType=DAY_TOUR|OVERNIGHT`

The response contains active catalog entries only. Pricing modes are `FLAT`,
`PER_GUEST`, `PER_NIGHT`, and `PER_QUANTITY`. Send `quantity` only for
`PER_QUANTITY`, within `maxQuantity`; the server derives all other quantities.
Catalog prices are advisory until checkout.

Continue to use:

`POST /api/v1/public/reservations/quote`

Quotes are non-binding. They create no reservation, guest profile, payment, or
inventory hold. A quote can become unavailable before submission.

Include `selectedExtras` as an array of `{ extraId, quantity? }`. Each extra may
appear once. Read the authoritative `extras` line snapshots and
`pricing.extrasSubtotal`; never calculate the payable amount from cached catalog
prices. Early check-in is already reflected in `schedule.checkInTime`.

Read and display:

- `payment.fullPaymentRequired`, which is `true`.
- `payment.requiredAmount`, equal to `pricing.totalAmount`.
- The saved schedule fields and `timezone: Asia/Manila`.

Remove deposit selection and payment countdown UI from new booking screens.

### 2. Submit checkout and proof together

Use:

`POST /api/v1/public/booking-payment-requests`

Submit the contact/booking fields, the exact quoted total, the full claimed
payment amount, one private proof image, and a new UUID `idempotencyKey` in the
multipart request. The exact field names and file constraints are defined in
Swagger. The supported multipart fields are:

- `packageId`
- `startDate`
- `endDate` for overnight bookings only
- `guestCount`
- `firstName`, `lastName`, `email`, and `phone`
- optional `specialRequests`
- `selectedExtras` as JSON text containing the same quote selection array
- `quotedTotalAmount` and `amount`, as decimal strings with two fractional digits
- `method`
- optional `externalReference`
- UUID `idempotencyKey`
- exactly one proof `file`

The server recalculates price and availability. The quoted amount is used only
for conflict detection and is never the pricing authority. Missing, invalid, or
incorrectly sized proof must not create a hold.

The frontend must not call an unpaid reservation creation endpoint first. Keep
the idempotency key when retrying an identical request. A changed booking, amount,
or proof requires a new key. Changing an extra or quantity also requires a new
quote and idempotency key.

A successful `201` response is a payment review request, not a confirmed booking.

### 3. Show request state

Persist the returned payment-request reference and enough local request context
to let the customer return to the lookup screen.

- `PENDING_REVIEW`: the proof was accepted and `inventoryHeld` is `true`.
  Inventory is held while staff reviews the proof. There is no countdown and no
  automatic review expiry.
- `REQUIRES_RECONCILIATION`: `inventoryHeld` is `false`. A price change, amount
  mismatch, or availability conflict prevented a hold. Do not promise a booking,
  automatic refund, or date substitution.
- `APPROVED`: use the returned `bookingReference` and transition to the normal
  reservation lookup/details experience.
- Rejected requests retain proof/history and release their request-owned hold.
  A new attempt needs fresh quote/availability data and a new idempotency key.

Lookup uses:

`POST /api/v1/public/booking-payment-requests/lookup`

Send the JSON `reference` and matching normalized `email`. Private proof access
links expire after five minutes; refresh detail or lookup data when needed.
If signing or another provider response fails after the request is committed,
retry with the same submission key. Do not show the customer that the request
disappeared until a fresh lookup confirms its state.

### 4. Retired booking creation

These routes are retired for new bookings and return `410 Gone`:

- `POST /api/v1/public/reservations`
- `POST /api/v1/reservations`

Do not build a fallback around them. The staff route also cannot be used to bypass
full payment or `payments:review` approval.

Historical pending and confirmed reservations remain readable under their legacy
rules. Do not bulk-expire, rewrite, or reinterpret them in the frontend.

Existing reservation lookup, occupants, assignments, status/notes, reservation
ledger, refunds, legacy proof submission/lookup/review, and pending deadline
extension routes remain available for historical or otherwise compatible flows.
Do not remove those screens solely because new bookings use payment requests.

### Payment status models

The backend has two payment-proof models. Do not combine their status values:

- `PaymentSubmission` is the legacy model for an already-created reservation.
  Its `PaymentSubmissionStatus` values are `PENDING`, `APPROVED`, and `REJECTED`.
  Use the legacy `payment-submissions` routes only for historical or compatible
  existing reservations.
- `BookingPaymentRequest` is the current model for a new booking before a
  reservation exists. Its `BookingPaymentRequestStatus` values are
  `PENDING_REVIEW`, `REQUIRES_RECONCILIATION`, `APPROVED`, and `REJECTED`.
  Use the `booking-payment-requests` routes for all new bookings.

An approved legacy `PaymentSubmission` creates a payment on its existing
reservation. An approved `BookingPaymentRequest` creates the reservation and
its full verified payment together. A `BookingPaymentRequest` in
`PENDING_REVIEW` or `REQUIRES_RECONCILIATION` has no `PaymentSubmission` and no
verified `Payment` record yet.

## Staff payment review

Use the authenticated booking payment request list and detail routes under:

`/api/v1/booking-payment-requests`

The list requires `payments:review` and is paginated, oldest-first. Its status
filter defaults to `PENDING_REVIEW`; supported statuses are
`PENDING_REVIEW`, `REQUIRES_RECONCILIATION`, `APPROVED`, and `REJECTED`.
The detail response can include the saved booking snapshot, signed proof access,
held units, reviewer metadata, and reservation/payment links. Do not expose
provider identifiers, idempotency fingerprints, or permanent proof URLs.

Staff must inspect the private proof, verify the full saved total, and then use:

- `POST /api/v1/booking-payment-requests/:id/approve`
- `POST /api/v1/booking-payment-requests/:id/reject`

Approval is available only for an eligible `PENDING_REVIEW` request. A
`REQUIRES_RECONCILIATION` request cannot be directly approved. Rejection requires
a nonempty reason. Repeated identical approval or rejection requests must display
the original result rather than creating duplicate records.

Approval creates the fully paid confirmed reservation and preserves its saved
price, extra lines, policy, guest, and schedule snapshots. Later catalog edits
do not alter an existing request or reservation. New bookings have a 100%
payment snapshot and no payment deadline.

Approval is valid only for an eligible `PENDING_REVIEW` request without a
conflict. A reconciliation request is readable and rejectable but cannot be
approved directly. Identical action retries return the original result; changed
action details or opposing actions return `409`.

## Reservation and stay operations

Use the existing reservation list/detail and guest/occupant APIs. New booking
lists should support the reservation statuses exposed by Swagger, including
`CONFIRMED`, `CHECKED_IN`, and `CHECKED_OUT`.

Reservation detail and public lookup expose saved booking prices, payment
summary, extras, occupants, assignments, and schedule snapshots. Public lifecycle data
contains attendance timestamps/status but never staff actor IDs, readiness
details, or another guest's private information.

Staff catalog management uses `GET/POST/PATCH /api/v1/booking-extras` and the
`booking-extras:read`, `booking-extras:create`, and `booking-extras:update`
permissions. Inactivating or repricing an item affects only fresh quotes and
submissions.

### Arrival and active-stay queues

- Arrivals: `GET /api/v1/reservations?status=CONFIRMED&from=YYYY-MM-DD&to=YYYY-MM-DD`
- Active stays: `GET /api/v1/reservations?status=CHECKED_IN`
- Overdue stays: `GET /api/v1/reservations?overdue=true`
- Active stays not yet overdue: `GET /api/v1/reservations?overdue=false`

The overdue filters imply `CHECKED_IN`; combining them with another status is
invalid. Only lowercase `true` and `false` are accepted. Date filters use booked
start dates, not departure dates. Filters apply before pagination and counting.

Overdue begins at the exact saved departure minute in Manila. The status does not
change automatically; staff must perform check-out.

### Readiness and check-in

Before presenting an action confirmation, call:

`GET /api/v1/reservations/:id/stay-readiness`

Readiness is advisory. The check-in action reruns all checks transactionally.

Call:

`POST /api/v1/reservations/:id/check-in`

with no body or `{}`. Do not send a date, timestamp, amount, or room allocation.
Check-in requires a confirmed, fully settled booking, complete occupants, valid
assignments, a free physical unit, and the saved arrival window.

Common check-in blockers include:

- `WRONG_STATUS`
- `OUTSIDE_BOOKED_DATES`
- `BEFORE_CHECK_IN_TIME`
- `CHECK_IN_WINDOW_ENDED`
- `INCOMPLETE_OCCUPANTS`
- `PAYMENT_DUE`
- `INVALID_ASSIGNMENTS`
- `UNIT_OCCUPIED`

### Check-out

Call:

`POST /api/v1/reservations/:id/check-out`

with no body or `{}`. Check-out requires complete occupants, zero verified
reservation balance, returned rental equipment, and zero rental debt.

Rental blockers are independent of the reservation payment summary:

- `RENTAL_ITEMS_OUTSTANDING`
- `RENTAL_PAYMENT_DUE`

Early and overdue check-out are allowed when blockers are cleared. Check-out
clears current physical occupancy but keeps the original scheduled assignment
blocking through the booked dates. No automatic check-out or automatic rental
return occurs.

Repeated identical check-in or check-out requests preserve the original action
and timestamp. After a timeout or response failure, refresh the reservation and
retry the same action rather than starting a new workflow.

### Guests and assignments

Complete occupants are required at check-in and throughout an active stay.
Authorized staff may correct active occupants only while preserving the exact
booked count. Public replacement stops after arrival. Room assignments cannot be
replaced during an active stay.

The check-in/check-out permissions do not grant guest-edit or payment authority.
Use the separate authorized APIs for those operations.

## Equipment rentals

Equipment rentals are on-site only and are available only to checked-in guests.
They are not public advance holds or standalone walk-in rentals.

### Configuration

Settings are read and updated through:

- `GET /api/v1/settings`
- `PATCH /api/v1/settings`

Rental hours are `rentalOpeningTime` and `rentalCutoffTime`, in Manila `HH:mm`.
Defaults are `06:00` and `17:00`; opening must be before cutoff.

Equipment types may use `PER_INTERVAL` with a positive whole-minute
`rentalIntervalMinutes` from 1 through 1440. Existing `PER_HOUR`, `PER_DAY`, and
`PER_USE` behavior remains available. Money remains a decimal string.

Equipment type management keeps its existing routes and permissions. Its rental
fields include `isRentable`, `rentalPrice`, `pricingMode`, and nullable
`rentalIntervalMinutes`. When switching away from `PER_INTERVAL`, clear the
interval. For non-interval modes, send `rentalIntervalMinutes: null` or omit it
as specified by the current Swagger schema.

### Availability and issuance

Availability is advisory and creates no hold:

`GET /api/v1/equipment-rentals/availability/:equipmentTypeId`

It reports current capacity, rate, operating hours, and whether the type is
rentable. The server rechecks all of these during issuance.

Issue equipment through:

`POST /api/v1/equipment-rentals`

The request must include the linked reservation, equipment type, quantity,
prepaid blocks, expected rate, full received payment, and a UUID
`idempotencyKey`. Staff must verify receipt before submitting. Individual assets
may be selected explicitly, or the server may assign them automatically. Quantity
tracked equipment cannot receive asset IDs.

The server calculates issuance/payment timestamps and validates current rate,
capacity, operating hours, stay state, and ownership in one transaction.

A successful `201` returns the rental, saved rate/duration, assignments, charges,
payments, and independent rental balance. On `409`, refresh the stay, rate, and
capacity before attempting a changed operation. Do not automatically refund or
silently change the requested rental.

Read an issued or returned rental with:

`GET /api/v1/equipment-rentals/:id`

This requires `rentals:read` and returns the same rental detail shape used by
the queue response.

### Rental queues

Use:

`GET /api/v1/equipment-rentals`

Supported filters include:

- `status=ISSUED` for active rentals.
- `overdue=true` for rentals at or past their paid `dueAt`.
- `overdue=false` for issued rentals still within paid time.
- `status=RETURNED` for returned history.
- `reservationId`, `equipmentTypeId`, `search`, `from`, `to`, `page`, and `limit`.

Filters apply before counting and pagination. Defaults are page 1 and limit 20;
maximum limit is 100. Returned rentals can retain rental debt. No queue read
returns inventory or performs an automatic return.

### Return, charges, payments, and voids

All action requests require a UUID `idempotencyKey`. Reuse the same key only with
the identical payload and actor intent. No action accepts client timestamps.

- `POST /api/v1/equipment-rentals/:id/return`
- `POST /api/v1/equipment-rentals/:id/charges`
- `POST /api/v1/equipment-rentals/:id/payments`
- `POST /api/v1/equipment-rentals/:id/payments/:paymentId/void`

Returns are full returns only. Individual rentals require one condition for every
assigned asset: `NEW`, `GOOD`, `FAIR`, `POOR`, or `DAMAGED`. Quantity rentals may
send `damagedQuantity`. Returns may be recorded after closing, but must represent
actual collection. Damage makes inventory unavailable and does not clear debt.

Charges are staff-assessed, positive, and require a reason. There is no automatic
late/damage fee calculation. Rental payments must equal the full remaining rental
balance; partial, excess, and zero-due payments are rejected.

Payment voids require a reason and preserve the original payment, void metadata,
and purchased rental time. A void restores rental debt; it is not a refund and
does not release equipment.

Charge, payment, and void actions require the linked stay to remain checked in.
Clear both outstanding equipment and rental debt before check-out.

### Timed extensions

Use:

`POST /api/v1/equipment-rentals/:id/extensions`

Extensions require an issued and settled rental, a checked-in stay, current
`expectedDueAt` and `expectedRate`, full prepayment, and a UUID idempotency key.
Only timed rates can extend. The whole added duration must fit the saved/current
same-day operating window. Daily and per-use rentals cannot extend.

The new block begins at the existing due time, not at submission time. A conflict
requires refreshing the rental and asking staff to confirm the changed rate or
due time.

## Settings and legacy behavior

The current settings response exposes daily day-tour capacity, stay arrival and
departure clocks, rental opening/cutoff clocks, and `updatedAt`. Retired deposit
and payment-window settings are not part of the frontend contract. Sending those
fields, or unknown fields, returns `400`.

Settings edits affect new submissions. Existing reservations retain their saved
prices, payment policy, and schedule clocks.

## Frontend contract checklist

The contract work represented by this checklist is implemented. Use it as a
verification checklist when the frontend is connected to the deployed backend.

- Generate or update a typed client from current Swagger.
- Add a single API error normalizer and a single access-token refresh interceptor.
- Keep idempotency keys stable across retries for every submission/action endpoint.
- Add explicit loading, conflict, permission, validation, and expired-session states.
- Remove unpaid booking creation, deposit choice, and payment countdown flows.
- Support `PENDING_REVIEW`, `REQUIRES_RECONCILIATION`, and `APPROVED` payment states.
- Support complete occupants before check-in and rental blockers before check-out.
- Treat availability and readiness as advisory until the transactional action succeeds.
- Refresh detail/queue data after every mutation and after relevant `409` responses.
- Never expose another guest's private information when rendering conflict messages.
- Verify mobile layouts for multipart proof upload, queues, blocker lists, and
  rental return forms.

## Release checklist

1. Coordinate the frontend/backend release for the completed contract, including
   booking extras. The old reservation creation routes return `410`.
2. Apply the ordered migrations in the target environment before starting the
   backend release. The development database migrations were applied on
   2026-09-13; production rollout is separate and not authorized by that work.
  The stay schedule migration is `20260912003000_stay_time_policy`; rental
  migrations are `20260913000000_rental_hours_and_interval_pricing`,
  `20260913001000_equipment_rental_foundation`, and
  `20260913002000_rental_operation_retries`. Apply all earlier prerequisite
  migrations in their committed order as well.
3. Run nonproduction tests against real PostgreSQL for booking overlap/capacity,
   payment-request submission and approval, occupancy uniqueness, shared locks,
   rental issuance, returns/extensions, inventory edits, retries, and checkout
   races.
4. Test default and custom Manila schedule/rental hours, saved schedule snapshots,
   full payment amounts, private proof expiry, and permission differences.
5. Confirm that existing historical reservations, proofs, balances, and deadlines
   remain readable and unchanged.
6. Monitor `400`, `401`, `403`, `409`, `410`, `429`, and `503` responses after release.
7. Roll back through the deployment process only after checking that no new
   frontend request is still targeting the retired creation endpoints.

The backend implementation has passed its repository unit, E2E, build, lint, and
live rental verification checks. Production deployment and production data changes
remain a separate authorized activity.
