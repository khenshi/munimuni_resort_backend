# Frontend Integration Guide — Customer Checkout Holds

**Updated:** 2026-10-18 (Asia/Manila)
**Status:** Finished — backend contract and admin frontend implemented

Customer checkout uses a server-enforced payment window. The default window is
ten minutes and staff can change it in resort settings for future holds. Use
the backend base URL and `/api/v1` prefix. Dates use `YYYY-MM-DD`, times use
`HH:mm` in `Asia/Manila`, and money values are decimal strings with two
fractional digits.

## Start and refresh a hold

Quotes and availability are advisory. Start the hold only after the customer
has confirmed the booking details and selected payment option:

```text
POST /api/v1/public/checkout-holds
```

Send the booking details, selected extras, `paymentOption` (`FULL` or
`DOWNPAYMENT`) and a new UUID `idempotencyKey`. The response contains the
authoritative frozen booking snapshot, required amount, assigned inventory when
the package needs units, and a server `expiresAt`:

```json
{
  "reference": "HOLD-0123456789ABCDEF",
  "status": "ACTIVE",
  "expiresAt": "2026-10-16T04:10:00.000Z",
  "totalAmount": "1200.00",
  "paymentOption": "FULL",
  "downpaymentPercentage": 50,
  "requiredInitialAmount": "1200.00",
  "inventoryHeld": true,
  "booking": { "package": {}, "stay": {}, "contact": {}, "pricing": {} }
}
```

Refresh the same hold with:

```text
GET /api/v1/public/checkout-holds/:reference
```

Refreshing never creates another hold. Keep the countdown based on the server
timestamp, and stop accepting payment input when the server reports `EXPIRED`
or `inventoryHeld: false`. A browser timer is only a display aid.

The public payment-account route remains the source for current receiving
account instructions. Do not persist or invent an account selection in the
checkout hold.

## Cancel checkout

Offer an explicit **Cancel checkout** action before proof submission:

```text
POST /api/v1/public/checkout-holds/:reference/cancel
Content-Type: application/json

{"idempotencyKey":"7df3616b-17ce-453b-8754-405011f62f5e"}
```

Send the **original hold creation** idempotency key, not the payment-proof key
or a newly generated key. Treat this client-held key as a cancellation
credential: retain it with the hold reference across refreshes, do not put it
in URLs, analytics or logs, and never display it. Reference alone cannot cancel.
No customer account or staff permission is required. This route has the same
public hold rate limit (20 requests per minute).

A successful response is HTTP `200` with the existing checkout-hold response
shape: `status: EXPIRED`, `inventoryHeld: false`, and `expiresAt` at or before
the server's cancellation time. Inventory is released in the same transaction.
Repeated cancellation and cancellation after natural expiry return the expired
hold without extending it. A cancelled hold cannot be restarted with its old
idempotency key; a new checkout needs a new key and availability validation.

Errors:

- `400`: missing/invalid key, invalid hold reference or unexpected fields.
- `404`: missing hold or incorrect key (same response for both).
- `409`: proof already submitted and the hold converted; cancellation cannot
  remove a payment-review request or its inventory.
- `429`: rate limit exceeded.

Cancellation and payment submission are serialized. If cancellation wins,
subsequent proof follows the existing expired-window rejection behavior; if
submission wins, cancellation returns `409`. Disable Cancel while uploading or
submitting proof, and do not offer it after a transfer has already been made;
show instructions to submit proof or contact support instead.

For deliberate in-app navigation away from payment, ask the customer to
confirm abandoning checkout, then await cancellation before leaving. Do not
cancel on refresh, tab hiding, switching to a bank app, or generic page unload.
Customers often leave the page temporarily to make their transfer, and browser
unload requests are unreliable. Keep server expiry as the fallback when a tab
closes, connectivity is lost, or cancellation fails. A countdown continues from
the original expiry after returning to the page.

## Submit payment proof

During the active window, submit one manual-transfer proof file:

```text
POST /api/v1/public/booking-payment-requests
```

Use multipart fields `holdReference`, `amount`, `externalReference`,
`idempotencyKey` and `file`. The amount must exactly match the hold's
`requiredInitialAmount`.

- A timely matching proof returns `PENDING_REVIEW` and keeps inventory held
  until staff approves or rejects it.
- A late proof returns `REJECTED` with
  `rejectionCode: PAYMENT_WINDOW_EXPIRED`.
- A mismatched amount returns `REJECTED` with
  `rejectionCode: AMOUNT_MISMATCH`.

Rejected proof and its evidence remain available for support investigation, but
they create no payment or reservation. A late or failed submission must not
silently start a new hold; the customer must begin checkout again with a new
idempotency key. Customer-support handling for a transfer made after expiry or
with the wrong amount is outside the reservation and payment ledger workflow.

Use the returned payment-request `reference` with:

```text
POST /api/v1/public/booking-payment-requests/lookup
```

to show the current review result. Private proof URLs are short-lived and must
not be stored in browser state.

## Approval and balances

Staff approval creates one `CONFIRMED` reservation and one initial payment in a
single transaction. Full payment produces a zero reservation balance.
Downpayment approval confirms the reservation and leaves the remaining balance
due; it does not require another booking-approval step. The customer may pay
the balance through the existing reservation payment-submission workflow or
onsite before check-out. There is no reservation payment deadline or automatic
reservation expiry.

## Client checklist

- Start one hold when the customer proceeds to payment.
- Preserve the hold reference and original creation key across page refreshes and retries.
- Provide explicit cancellation before payment; await cancellation on confirmed in-app abandonment.
- Show the server `expiresAt` countdown and refresh the hold before submission.
- Disable submission after expiry, while still handling a server-side expiry
  response for stale clients.
- Use the frozen required amount from the hold response.
- Do not create a reservation in the customer client.
- Do not expose proof URLs, provider IDs or idempotency fingerprints.
- On expiry, start a new quote/hold flow instead of retrying the old proof.

## Removed contract

The frontend must not use `paymentDeadline`, reservation expiry timers,
`reservationPaymentWindowHours`, `BookingPaymentRequest.method`,
`REQUIRES_RECONCILIATION`, or `NEEDS_RECONCILIATION`. Reservation statuses are
`CONFIRMED`, `CHECKED_IN`, `CHECKED_OUT` and `CANCELLED`.
