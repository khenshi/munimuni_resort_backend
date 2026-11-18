# Voucher Integration Guide

The backend calculates voucher discounts after resolving package and seasonal
prices. The frontend submits only the voucher code and displays the returned
server totals; it must not calculate discounts locally.

## Staff management

Staff with the voucher permissions can use:

- `GET /api/v1/vouchers`
- `GET /api/v1/vouchers/:id`
- `POST /api/v1/vouchers`
- `PATCH /api/v1/vouchers/:id`

Voucher codes are normalized to uppercase, cannot be changed after creation,
and are deactivated/reactivated with a reason. Staff responses include
`maxRedemptions` (`null` means unlimited), `redemptionsUsed`,
`redemptionStatus` (`AVAILABLE`, `HELD`, or `CONSUMED`), and `redeemedAt`. A
voucher can target a package type, selected package IDs, or the intersection of
both. Basic Day Tour is identified by its package ID, not its display name.

## Booking workflow

Include `voucherCode` in the relevant server request:

- public quote and checkout-hold requests;
- staff checkout-hold and walk-in requests; and
- customer or staff booking-amendment previews.

The quote/preview response returns `pricing.voucher`,
`pricing.discountAmount`, `pricing.discountAllocations`, gross subtotals, and
the final `pricing.totalAmount`. Use these values for the review screen and
payment amount.

Each new discount allocation identifies its `type` (`PACKAGE`, `ENTRANCE`, or
`EXTRA`), `lineId`, date, eligible amount, and allocated discount. Older saved
snapshots may contain aggregate allocation rows for compatibility; clients
should render the rows returned by the server without recomputing them.

## Discount behavior

- `SUBTOTAL` applies once to the eligible package/entrance subtotal, optionally
  including all selected booking extras.
- `PER_NIGHT` applies independently to each charged overnight night; checkout
  is excluded.
- `PACKAGE_ONLY` includes package and entrance charges, including Basic Day
  Tour per-guest pricing.
- `PACKAGE_AND_EXTRAS` includes booking extras for subtotal vouchers. For
  per-night vouchers, only nightly extras have a deterministic nightly basis.
- Percentage discounts use Decimal arithmetic and are rounded to two decimals.
- Fixed discounts are capped at the eligible amount.
- Voucher stacking is not supported.
- A voucher cannot produce a zero-total booking in the current payment flow.

The response's gross price lines remain the original seasonal/package prices.
The discount is recorded separately and saved into the booking snapshot. Later
voucher edits or deactivation do not change an existing reservation or hold.

Revenue sales reports expose `bookingGrossSales`, `bookingDiscounts`, and
`bookingSales`. Gross booking sales are the completed net booking sales plus the
saved voucher discount, so booking extras and approved financial adjustments
already included in completed sales remain included. Discounts are reporting
values only and never create payment or refund ledger rows.

Each voucher code has a redemption limit. A positive `maxRedemptions` value
limits successful bookings to that many uses; `null` allows unlimited uses.
Multiple codes may share the same discount rules, but each code tracks its own
capacity. A quote or amendment preview does not consume a use. Each checkout
hold temporarily reserves one use; expiry, cancellation, or payment-proof
rejection releases it. Successful payment approval, staff-hold completion, or
walk-in creation consumes it permanently. Cancellation or refund does not
restore a consumed use. The frontend must not calculate or reserve capacity
locally; use the server response and handle an exhausted code as a fresh-quote
conflict. Staff APIs may receive `VOUCHER_ALREADY_HELD`,
`VOUCHER_ALREADY_CONSUMED`, or `VOUCHER_UNAVAILABLE` in a conflict response.

During an amendment preview, the server revalidates and recalculates the
voucher. If it is no longer valid, the preview returns a conflict rather than
silently removing the discount.
