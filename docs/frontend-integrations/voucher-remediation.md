# Voucher Remediation and Release Hardening Guide

Use this guide with the [Voucher Integration Guide](./vouchers.md). It covers
the frontend-facing behavior added to make voucher conflicts, payment-proof
rejections, saved discount evidence, staff redemption state, and revenue
reporting safe to consume.

The backend remains the pricing and lifecycle authority. Money values are
decimal strings, dates are `YYYY-MM-DD`, timestamps are ISO values, and resort
operating times use `Asia/Manila`.

## Public voucher conflicts

The following public flows may resolve or reserve a voucher:

- `POST /api/v1/public/reservations/quote`
- `POST /api/v1/public/checkout-holds`
- `POST /api/v1/public/booking-management/preview`

When another checkout or reservation already owns the code, public responses
use one generic conflict code:

```json
{
  "code": "VOUCHER_UNAVAILABLE",
  "message": "Voucher code is unavailable; request a fresh quote"
}
```

Do not tell the customer whether the code is held or already consumed. On a
`409` with `code: VOUCHER_UNAVAILABLE`:

1. discard the stale quote or preview;
2. ask the customer to request a fresh quote; and
3. require a new checkout hold and idempotency key if they continue.

An invalid, inactive, expired, or package-incompatible code can still return a
`400` validation/business-rule error. Treat it as an invalid code input, not as
proof that another customer owns it.

Do not calculate a replacement discount locally or silently remove a voucher
from an amendment preview. Show the server error and require a new preview.

## Discount evidence and allocation rendering

Use the returned `pricing` object from the quote, hold, reservation, or
amendment preview. Relevant fields include:

```json
{
  "packageSubtotal": "37500.00",
  "entranceSubtotal": "0.00",
  "extrasSubtotal": "500.00",
  "voucher": {
    "code": "STAY10",
    "applicationBasis": "SUBTOTAL",
    "chargeScope": "PACKAGE_AND_EXTRAS"
  },
  "discountAmount": "3800.00",
  "discountAllocations": [
    {
      "type": "PACKAGE",
      "lineId": "a909eb13-c9a5-40b3-9d59-e6ef42c1ef38",
      "date": "2026-09-10",
      "eligibleAmount": "12500.00",
      "discountAmount": "1250.00"
    },
    {
      "type": "EXTRA",
      "lineId": "b9271c63-36dc-4c1e-adc6-27d58b019ba8",
      "date": "2026-09-10",
      "eligibleAmount": "500.00",
      "discountAmount": "50.00"
    }
  ],
  "totalAmount": "34200.00"
}
```

Display the server's totals and allocations without recomputing them. New
allocations identify `type` (`PACKAGE`, `ENTRANCE`, or `EXTRA`), `lineId`,
`date`, `eligibleAmount`, and `discountAmount`. The allocation amounts sum to
`pricing.discountAmount` and explain which saved pricing lines received the
discount.

Older saved version-5 snapshots may contain aggregate allocation rows without
`type` or `lineId`, and may use a nullable date. Render those rows as an
aggregate discount breakdown. Do not assume that every historical row has the
new identity fields.

For per-night vouchers, render each charged night returned by the server;
checkout is not a charged night. For subtotal vouchers, dates may represent
the saved line basis rather than a new client-calculated nightly charge.

## Payment-proof rejection and voucher release

Submit payment proof through:

```text
POST /api/v1/public/booking-payment-requests
```

An exact, timely proof returns `status: PENDING_REVIEW` and keeps the voucher
reserved while staff reviews it. A mismatched or late proof returns a rejected
request with one of these codes:

- `AMOUNT_MISMATCH`
- `PAYMENT_WINDOW_EXPIRED`

For either immediate rejection, the response has `inventoryHeld: false`; no
reservation or payment is created, and the temporary voucher claim is
released. The proof record remains available for its normal support/review
history.

Do not retry the same hold after either rejection. The hold has already been
converted to a payment-request record, so the customer must obtain a fresh
quote, create a new checkout hold, and submit a new proof with a new
idempotency key. Repeating the original request key returns the original
result and does not create a new claim.

After staff approval, the voucher is consumed permanently. Hold expiry,
explicit cancellation, and payment-proof rejection release a temporary claim;
canceling or refunding a completed reservation does not restore a consumed
code.

## Staff voucher state

Staff voucher list/detail responses use:

- `AVAILABLE` — no active or permanent redemption;
- `HELD` — temporarily reserved by an active checkout workflow; or
- `CONSUMED` — permanently attached to a reservation.

`GET /api/v1/vouchers` and `GET /api/v1/vouchers/:id` reconcile expired active
checkout holds before returning this state. The frontend can use
`redemptionStatus` and `redeemedAt` directly; it does not need a separate
expiry-cleanup request.

Staff-only conflicts may retain diagnostic codes such as
`VOUCHER_ALREADY_HELD` and `VOUCHER_ALREADY_CONSUMED`. These codes must not be
forwarded to customer-facing UI. Staff can retry a changed booking request
after the server returns a conflict, but must use a new quote/hold where the
workflow requires one.

## Revenue sales fields

`GET /api/v1/revenue/sales?from=YYYY-MM-DD&to=YYYY-MM-DD` now returns:

```json
{
  "bookingGrossSales": "5500.00",
  "bookingDiscounts": "500.00",
  "bookingSales": "5000.00",
  "rentalSales": "1000.00",
  "completedSales": "6000.00"
}
```

- `bookingGrossSales` is completed net booking sales plus the saved voucher
  discount. Booking extras and approved financial adjustments already included
  in completed booking sales remain included.
- `bookingDiscounts` is the saved voucher discount total for completed stays.
- `bookingSales` remains completed net booking sales after discounts.
- `completedSales` remains `bookingSales + rentalSales`.

All four values are reporting fields only. Discounts do not create payment,
refund, or cash-movement ledger rows. Use the server values for reports and
avoid treating `bookingDiscounts` as money received.

## Frontend release checklist

- Send only the voucher code; never send a client-calculated discount.
- Treat public `VOUCHER_UNAVAILABLE` as a fresh-quote conflict.
- Never expose held-versus-consumed state in customer UI.
- Render allocation rows defensively for both new line-level and legacy
  aggregate snapshots.
- After `AMOUNT_MISMATCH` or `PAYMENT_WINDOW_EXPIRED`, start a fresh hold and
  use a new proof idempotency key.
- Use `inventoryHeld` and server status, not browser timers or local voucher
  state, to control payment actions.
- Read gross, discount, and net revenue fields as decimal strings.
