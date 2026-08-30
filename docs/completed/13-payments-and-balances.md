# Milestone 13: Payments and Reservation Balances

## Outcome

Authorized resort staff can record manual payments, issue refunds, void
incorrect financial entries, and view a reservation's immutable transaction
history. Public and staff reservation responses expose a derived balance
summary without exposing transaction details to customers.

This milestone records payments already collected through cash, bank transfer,
e-wallet, an external card terminal, or another external method. It does not
process cards or connect to an online payment gateway.

[Milestone 14](./14-reservation-deposits-and-payment-proofs.md) extends this
ledger with customer proof submissions, staff verification, required deposits,
deadlines, expiry, and automatic reservation confirmation.

## Implemented API

| Method | Route                              | Permission        | Purpose                      |
| ------ | ---------------------------------- | ----------------- | ---------------------------- |
| `GET`  | `/reservations/:id/payments`       | `payments:read`   | Summary and transaction list |
| `POST` | `/reservations/:id/payments`       | `payments:create` | Record received money        |
| `POST` | `/payments/:id/refunds`            | `payments:refund` | Record returned money        |
| `POST` | `/payments/:id/void`               | `payments:void`   | Void an incorrect payment    |
| `POST` | `/payment-refunds/:id/void`        | `payments:void`   | Void an incorrect refund     |

Reservation creation, public lookup, and staff reservation list/detail
responses contain `paymentSummary`. Full payment and refund history is
available only through the permission-protected staff history route.

## Accounting rules

`Reservation.totalAmount` remains the official booking-price snapshot. The
following values are calculated from non-voided ledger entries:

```text
paidAmount     = active payments
refundedAmount = active refunds
netPaidAmount  = paidAmount - refundedAmount
balanceDue     = max(totalAmount - netPaidAmount, 0)
```

Payment states are `UNPAID`, `PARTIALLY_PAID`, `PAID`, and `REFUNDED`. The
backend prevents overpayment and prevents active refunds from exceeding their
original payment. A payment with active refunds must not be voided until those
refund entries are voided.

Payments and refunds are never edited or deleted. Corrections use explicit
void actions so the original facts and responsible staff members remain
traceable. Cancelling a paid reservation does not automatically refund it.

## Correctness and security

- Financial mutations use reservation-scoped PostgreSQL advisory locks.
- Optional UUID idempotency keys prevent duplicate payment/refund submission.
- Payment creation is limited to pending and confirmed reservations.
- Refunds remain possible after cancellation when refundable money exists.
- Front Desk receives read/create by default; Manager, Admin, and Superadmin
  also receive refund/void by default.
- Audits identify the action and safe totals without storing customer contact,
  notes, external references, reasons, or idempotency keys.
- Card numbers, CVVs, provider secrets, and raw database errors are never
  accepted or returned.

## Database migration

- `20260827050000_payment_ledger`

Production and shared environments apply it using
`npm run prisma:migrate:deploy`.

## Verification

The milestone includes Zod DTO tests, payment-summary and service unit tests,
permission and route E2E tests, privacy assertions, Swagger success/error
examples, database constraints, and deployment-compatible Prisma generation.

## Deferred work

- Online payment gateways and webhooks
- Official receipt or tax-invoice numbering
- Accounting exports and reconciliation reports
- Discounts, taxes, fees, add-ons, repricing, and multiple currencies
- Offline payment synchronization
