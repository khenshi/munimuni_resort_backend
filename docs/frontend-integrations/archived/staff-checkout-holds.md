# Frontend Integration Guide — Staff Advance Booking

**Updated:** 2026-10-16 (Asia/Manila)
**Status:** Finished — backend contract and admin frontend implemented

The Admin frontend uses a protected checkout hold when staff creates an
advance booking. The hold starts when the Admin user enters the Payment step,
not while staff is editing booking details. The backend rechecks price,
capacity, required accommodation resources and the configured
`checkoutHoldMinutes` value before holding inventory. Money is always a
two-decimal string and dates use `YYYY-MM-DD`.

## Permissions and hold lifecycle

- Creating and completing a staff hold requires both `reservations:create` and
  `payments:create`.
- Reading a staff hold requires both `reservations:read` and `payments:read`.
- Staff holds use `STAFF-HOLD-<16 uppercase hex characters>` references and are
  separate from public `HOLD-...` references. Never send a staff reference to
  a public customer route.
- `expiresAt` is server authority. An active hold keeps its selected units and
  shared capacity until completion or expiry.
- A successful completion immediately creates a `CONFIRMED` reservation. It
  does not create a `BookingPaymentRequest` or enter the payment-review queue.

## Start the hold

```text
POST /api/v1/checkout-holds/staff
Authorization: Bearer <access token>
```

Send the same booking details used for the quote, plus `paymentOption` and a
new UUID `idempotencyKey`:

```json
{
  "packageId": "0cbf350d-edcf-49d0-b596-6e42a45be829",
  "startDate": "2026-10-20",
  "endDate": "2026-10-22",
  "guestCount": 2,
  "firstName": "Maria",
  "lastName": "Santos",
  "email": "maria@example.com",
  "phone": "+639171234567",
  "specialRequests": "Quiet room requested",
  "selectedExtras": [],
  "paymentOption": "FULL",
  "idempotencyKey": "7df3616b-17ce-453b-8754-405011f62f5e"
}
```

The response returns the frozen booking snapshot, exact total and required
initial amount, selected inventory state, and the server expiry:

```json
{
  "reference": "STAFF-HOLD-A1B2C3D4E5F60708",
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

Retrying the same payload with the same hold-start idempotency key returns the
original hold. Reusing that key for changed booking details or another
workflow returns `409 Conflict`.

Refresh a hold with:

```text
GET /api/v1/checkout-holds/staff/:reference
Authorization: Bearer <access token>
```

## Complete the hold

Submit one multipart request with the exact amount, the selected active
receiving account, the transfer reference and one proof image:

```text
POST /api/v1/checkout-holds/staff/:reference/complete
Authorization: Bearer <access token>
Content-Type: multipart/form-data
```

Fields:

| Field | Type | Rule |
| --- | --- | --- |
| `amount` | decimal string | Must exactly equal `requiredInitialAmount` |
| `paymentAccountId` | UUID | Must identify an active resort payment account |
| `externalReference` | string | Required, 1–150 characters |
| `idempotencyKey` | UUID | New key for this completion intent |
| `file` | image | Required JPEG, PNG or WebP, at most 5 MB |

The payment method and receiving-account snapshot are resolved from the
selected payment account. Do not send or invent a `method` field.

A successful response contains the normal staff reservation representation and
the recorded initial payment:

```json
{
  "reservation": { "bookingReference": "MUNI-A1B2C3D4E5F60708", "status": "CONFIRMED" },
  "payment": {
    "payment": { "amount": "1200.00", "method": "E_WALLET" },
    "paymentSummary": { "balanceDue": "0.00", "state": "PAID" }
  }
}
```

`FULL` confirms with zero balance. `DOWNPAYMENT` also confirms immediately,
but the response payment summary leaves the remaining balance due.

## Errors and retries

- `404`: staff hold or payment account does not exist.
- `409`: amount mismatch, inactive account, held-unit conflict, already
  completed hold, or changed idempotency intent.
- `410`: the hold expired before completion; staff must start a new hold.
- `502`: private proof storage failed before the transaction began.

Completion is transactional: one valid completion creates one reservation, one
initial payment, one payment-evidence record, assignment ownership transfer,
and a converted hold. Retrying the same completion key with the same amount,
account, external reference and file returns the original confirmed result.
Changing any of those values, including the proof file, is rejected as a
different intent. No `payments:review` permission is required for this flow.

Walk-in creation remains on `POST /api/v1/reservations/walk-ins` and retains
its existing final-submission validation and immediate full-payment behavior.
