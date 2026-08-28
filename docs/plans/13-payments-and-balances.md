# Milestone 13 Plan: Payments and Reservation Balances

## Status

Completed on 2026-08-28. This document is retained as the implementation and
decision record for the milestone.

## Goal

Allow authorized resort staff to record and correct manual reservation
payments, issue refunds, view an immutable transaction history, and determine a
reservation's current balance reliably.

The first version will support payments collected outside this backend. It will
not connect to an online payment gateway or collect card credentials.

## Core accounting rule

`Reservation.totalAmount` remains the stored, official booking-price snapshot.
Payment totals are derived from financial records:

```text
paidAmount     = sum of non-voided payments
refundedAmount = sum of non-voided refunds
netPaidAmount  = paidAmount - refundedAmount
balanceDue     = max(reservation totalAmount - netPaidAmount, 0)
```

The derived payment state is:

| State            | Rule                                     |
| ---------------- | ---------------------------------------- |
| `UNPAID`         | `netPaidAmount === 0`                    |
| `PARTIALLY_PAID` | `0 < netPaidAmount < totalAmount`        |
| `PAID`           | `netPaidAmount === totalAmount`          |
| `REFUNDED`       | Money was collected and net paid is zero |

The backend prevents overpayment, so an `OVERPAID` state is unnecessary. A
refund increases the balance due; it does not modify the reservation price.

Financial summaries are calculated by the database when requested. Do not add
mutable `paidAmount` or `balanceDue` columns to `Reservation`, because cached
totals can drift away from the transaction history.

## Recommended initial scope

- Staff-recorded payments only
- Philippine pesos only
- Partial payments are allowed
- At Milestone 13, payment recording did not automatically confirm a
  reservation; Milestone 14 supersedes this rule.
- At Milestone 13, no required deposit, deadline, or customer proof route
  existed; Milestone 14 implements all three.
- No online gateway, webhook, card token, or card details
- No accounting export, tax invoice, or official-receipt numbering yet
- Public reservation lookup receives a balance summary, not transaction history

The system-generated payment reference is an internal identifier, not a BIR
official receipt number. Staff may store an optional external reference from a
bank, e-wallet, terminal, or separately issued receipt.

## Payment methods

Use a controlled enum:

- `CASH`
- `BANK_TRANSFER`
- `E_WALLET`
- `CARD`
- `OTHER`

`CARD` means staff records a payment already processed through an external
terminal. The backend must never accept or store a card number, CVV, magnetic
stripe data, or provider secret.

## Data model

### `Payment`

| Field               | Rule                                         |
| ------------------- | -------------------------------------------- |
| `id`                | UUID primary key                             |
| `reference`         | Unique generated internal reference          |
| `reservationId`     | Required reservation owner                   |
| `amount`            | Positive `Decimal(12,2)`                     |
| `method`            | Controlled payment-method enum               |
| `externalReference` | Optional, trimmed, maximum 150 characters    |
| `note`              | Optional staff note, maximum 500 characters  |
| `receivedAt`        | Required payment date/time                   |
| `recordedByUserId`  | Required staff user                          |
| `voidedAt`          | Null unless corrected                        |
| `voidedByUserId`    | Staff member who voided it                   |
| `voidReason`        | Required when voided, maximum 500 characters |
| `createdAt`         | Server timestamp                             |

Payment amount, method, reference, reservation, recorder, and received time are
immutable after creation. A mistake is corrected by voiding and recording a new
payment.

### `PaymentRefund`

| Field               | Rule                                       |
| ------------------- | ------------------------------------------ |
| `id`                | UUID primary key                           |
| `reference`         | Unique generated internal reference        |
| `paymentId`         | Original payment being refunded            |
| `amount`            | Positive `Decimal(12,2)`                   |
| `method`            | Method used to return the money            |
| `externalReference` | Optional external transaction reference    |
| `reason`            | Required, maximum 500 characters           |
| `refundedAt`        | Required refund date/time                  |
| `recordedByUserId`  | Required staff user                        |
| `voidedAt`          | Null unless the refund entry was incorrect |
| `voidedByUserId`    | Staff member who voided the refund         |
| `voidReason`        | Required when the refund is voided         |
| `createdAt`         | Server timestamp                           |

Multiple partial refunds may reference one payment. Their active total cannot
exceed that payment's amount. A payment with any active refund cannot be voided;
staff must void the refund entries first. This preserves a comprehensible
financial chain.

Use `onDelete: Restrict` for financial relations. Payments and refunds must
never be cascade-deleted with reservations or staff accounts.

Recommended indexes:

- Payment: `(reservationId, receivedAt)`
- Payment: `(recordedByUserId, createdAt)`
- Refund: `(paymentId, refundedAt)`
- Unique internal references

Database check constraints enforce positive amounts and complete void metadata.

## Reservation-state rules

- New payments may be recorded only for `PENDING` or `CONFIRMED` reservations.
- Rejected and cancelled reservations cannot receive new payments.
- Existing payments remain visible after rejection or cancellation.
- Refunds are allowed for any reservation state when refundable money exists.
- Cancelling a paid reservation does not automatically create a refund.
- Reservation status and payment state remain separate concepts.

## Concurrency and correctness

Payment creation, payment voiding, refund creation, and refund voiding run in
transactions and take a reservation-scoped PostgreSQL advisory lock. Under the
lock, the service recalculates current active totals before writing.

This prevents simultaneous staff requests from:

- Overpaying a reservation
- Refunding the same payment beyond its remaining refundable amount
- Voiding a payment while another request creates its refund

Clients may send an optional UUID `idempotencyKey` when recording a payment or
refund. Store it with a unique constraint scoped to the operation type and
return the original result when the exact request is retried. Reusing a key with
different input returns `409 Conflict`. This protects against double submission
after a slow network response without building a generic idempotency platform.

## Permissions

Add:

- `payments:read` — view reservation balances and transaction history
- `payments:create` — record a received payment
- `payments:void` — void an incorrect payment or refund entry
- `payments:refund` — record money returned to a customer

Recommended defaults:

| Role         | Read | Create | Refund | Void |
| ------------ | ---- | ------ | ------ | ---- |
| `SUPERADMIN` | Yes  | Yes    | Yes    | Yes  |
| `ADMIN`      | Yes  | Yes    | Yes    | Yes  |
| `MANAGER`    | Yes  | Yes    | Yes    | Yes  |
| `FRONT_DESK` | Yes  | Yes    | No     | No   |

Superadmin can customize these assignments using the existing role-permission
API. Separating refund and void authority from normal collection limits the
impact of mistakes or misuse.

## Proposed staff routes

All paths are relative to `/api/v1`.

| Method | Route                        | Permission        | Purpose                      |
| ------ | ---------------------------- | ----------------- | ---------------------------- |
| `GET`  | `/reservations/:id/payments` | `payments:read`   | Summary and transaction list |
| `POST` | `/reservations/:id/payments` | `payments:create` | Record received money        |
| `POST` | `/payments/:id/void`         | `payments:void`   | Void an incorrect payment    |
| `POST` | `/payments/:id/refunds`      | `payments:refund` | Record a full/partial refund |
| `POST` | `/payment-refunds/:id/void`  | `payments:void`   | Void an incorrect refund     |

Use action routes rather than generic payment `PATCH` or `DELETE` routes because
financial entries are immutable and only explicit lifecycle operations are
allowed.

## Request rules

Record payment:

```json
{
  "amount": "2000.00",
  "method": "E_WALLET",
  "externalReference": "GCASH-123456789",
  "note": null,
  "receivedAt": "2026-08-27T09:30:00.000Z",
  "idempotencyKey": "260dd52d-3c2c-46de-86f7-44b40ccaf94d"
}
```

Record refund:

```json
{
  "amount": "500.00",
  "method": "E_WALLET",
  "externalReference": "GCASH-REFUND-123456789",
  "reason": "Guest-count adjustment",
  "refundedAt": "2026-08-28T03:00:00.000Z",
  "idempotencyKey": "c3ab3bd0-b136-45d3-a97c-d25c32cc7469"
}
```

Void requests contain a required `reason`. Amounts are decimal strings with
exactly two fractional digits. The API never accepts JavaScript floating-point
numbers for money.

`receivedAt` and `refundedAt` cannot be unreasonably future-dated. The initial
rule permits at most five minutes of clock skew. Historical dates are allowed
because staff may enter payments collected while temporarily offline, but the
server always preserves a separate `createdAt` timestamp.

## Response design

Payment history returns one reservation summary and ordered transaction data:

```json
{
  "reservation": {
    "id": "uuid",
    "bookingReference": "MUNI-A1B2C3D4E5F60708",
    "totalAmount": "5600.00"
  },
  "paymentSummary": {
    "paidAmount": "2000.00",
    "refundedAmount": "500.00",
    "netPaidAmount": "1500.00",
    "balanceDue": "4100.00",
    "state": "PARTIALLY_PAID"
  },
  "payments": []
}
```

Each payment contains its refunds and void metadata, but not internal user
credentials. Recorder/voider objects expose only staff ID, first name, last
name, and email.

Public reservation creation and booking-reference lookup return only
`paymentSummary`. They never return payment methods, external references,
notes, reasons, staff identities, or transaction history.

Staff reservation list and detail responses also receive `paymentSummary` so
the business frontend can show unpaid and partially paid filters/badges without
loading each transaction list. Filtering by payment state may be added only if
the resulting query remains clear and tested; it is not required for the first
implementation.

## Errors

- `400 Bad Request`: invalid amount/date, inactive reservation payment, missing
  void/refund reason, or refund exceeds the selected payment
- `401 Unauthorized`: missing or invalid staff access token
- `403 Forbidden`: required payment permission is missing
- `404 Not Found`: reservation, payment, or refund not found
- `409 Conflict`: overpayment, active refunds block payment voiding,
  idempotency-key mismatch, or concurrent financial conflict
- `429 Too Many Requests`: global rate limit exceeded

Never return provider secrets, card data, raw database errors, or another
reservation's transaction records.

## Auditing

Add privacy-conscious events:

- `payment.recorded`
- `payment.voided`
- `payment.refund_recorded`
- `payment.refund_voided`

Audit details may contain transaction reference, method, amount, and reason
presence, but not staff notes, external references, full void/refund reason,
customer contact details, or idempotency keys.

The financial tables remain the detailed source of truth. Audit logs show who
performed sensitive actions without duplicating the entire ledger.

## Incremental implementation and commit boundaries

### Part 1: Payment persistence and permissions

- Add payment/refund enums and models with database constraints and indexes.
- Add relations without modifying existing reservation price snapshots.
- Add the four payment permissions and recommended role assignments.
- Add migration, seed, Prisma, and permission tests.

Suggested commit:

```text
feat(payments): add financial ledger persistence
```

### Part 2: Recording and reading payments

- Add feature module, Zod DTOs, reference generation, and summary calculation.
- Add staff payment-history and record-payment routes.
- Enforce reservation state, balance, lock, and idempotency rules.
- Add audit, Swagger, unit, and e2e coverage.

Suggested commit:

```text
feat(payments): add payment recording and balances
```

### Part 3: Voids and refunds

- Add payment void, refund creation, and refund void workflows.
- Enforce refundable amounts, authority, immutability, and concurrency rules.
- Add audit, Swagger, unit, and e2e coverage.

Suggested commit:

```text
feat(payments): add void and refund workflows
```

### Part 4: Reservation integration

- Add `paymentSummary` to public and staff reservation responses.
- Keep full transaction history staff-only.
- Add serializer, privacy, and Swagger tests.

Suggested commit:

```text
feat(reservations): expose payment summaries
```

### Part 5: Documentation and hardening

- Update route and frontend integration guides.
- Add completed `docs/13-payments-and-balances.md` milestone record.
- Run Prisma validation/generation, migration status, unit/e2e tests, lint,
  formatting, build, Swagger generation, and deployment verification.

Suggested commit:

```text
docs(payments): complete payment integration
```

Stop after each part for review and commit before continuing.

## Acceptance criteria

- Reservation price snapshots never change because of a payment operation.
- Payment and refund financial facts cannot be edited or deleted.
- Active payments cannot exceed the reservation total.
- Active refunds cannot exceed their original payment.
- Retried submissions with the same idempotency key do not duplicate money.
- Balance summaries equal the active ledger entries.
- Public responses expose totals only, never transaction details.
- Front Desk cannot refund or void under default permissions.
- Every create, refund, and void operation is attributable and audited.
- All routes and error responses are documented and tested.

## Deferred work

- Online payment provider integration and webhooks
- Customer-submitted payments
- Card storage or processing
- Required deposits, due dates, and automatic reservation expiration
- Discounts, taxes, fees, add-ons, and reservation repricing
- Official receipt/tax invoice generation and numbering
- Accounting exports and reconciliation reports
- Multi-currency support
- Offline synchronization and conflict resolution

## Decision log

- 2026-08-27: Keep reservation totals as immutable booking snapshots.
- 2026-08-27: Derive paid, refunded, net, and balance values from ledger rows.
- 2026-08-27: Begin with staff-recorded external/manual payments only.
- 2026-08-27: Use explicit voids and refunds instead of edits or deletes.
- 2026-08-27: Defer gateway integration, deposit enforcement, and official
  receipts until their business and provider requirements are known.
