# Payment methods and accounts

**Updated:** 2026-11-08 (Asia/Manila)

Staff-recorded payments use the following rules across reservations, walk-ins,
equipment rentals, and refunds:

| Method | External reference | `paymentAccountId` |
| --- | --- | --- |
| `CASH` | Optional | Omit |
| `BANK_TRANSFER` | Required | Required active bank account |
| `E_WALLET` | Required | Required active wallet account |
| `CARD` | Required | Omit |
| `OTHER` | Required | Omit |

Payment accounts currently represent resort bank-transfer and e-wallet
receiving/payout accounts only. The server verifies that the selected account is
active and matches the submitted method, then stores an immutable account
snapshot with the payment.

## Staff advance bookings

`POST /api/v1/checkout-holds/staff/:reference/complete` accepts `amount`,
`method`, and `idempotencyKey`. For cash, omit `paymentAccountId`,
`externalReference`, and `file`. For non-cash methods, send the required fields
from the table above; the proof image is also required.

## Walk-ins and reservation payments

`POST /api/v1/reservations/walk-ins` and
`POST /api/v1/reservations/:reservationId/payments` accept
`paymentAccountId` when the method is `BANK_TRANSFER` or `E_WALLET`.
Reservation payment history returns `receivingAccountId` and
`receivingAccountSnapshot`.

## Equipment rentals

Initial issuance, outstanding-balance payments, and timed extensions accept the
same payment fields. Rental payment responses expose the captured receiving
account fields alongside each payment.

## Refunds

`POST /api/v1/payments/:paymentId/refunds` accepts all five methods. Cash refunds
do not need an account or reference. Non-cash refunds need a reference; bank
transfer and e-wallet refunds also require `paymentAccountId`. The selected
account is the resort payout account and may differ from the account used for
the original payment. Refund responses expose `payoutAccountId` and
`payoutAccountSnapshot`.

## Finance transaction details

`GET /api/v1/revenue/transactions` includes the saved non-cash
`externalReference` and a boolean `hasEvidence` for each receipt or refund.
It does not return private media URLs. Staff with `payments:read` may request a
short-lived evidence URL from `GET /api/v1/payments/:paymentId/evidence` or
`GET /api/v1/payment-refunds/:refundId/evidence`. Cash transactions do not need
an evidence request, and clients must not persist the returned private URL.
