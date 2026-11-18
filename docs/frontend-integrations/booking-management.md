# Booking-management frontend integration

This guide is the handoff contract for the customer booking-management flow
and the staff/admin review flow. The API paths below are relative to the
configured API base URL, normally `/api/v1`.

## Shared contract

- Booking-management is public but requires an email-verified management token;
  customers do not need an account.
- Send `Authorization: Bearer <managementToken>` on every request after OTP
  verification, including payment-proof submission.
- Keep the management token in frontend memory. Do not put it in URLs, logs,
  analytics events, or persistent browser storage.
- Money values are decimal strings such as `"1250.00"`, never JavaScript
  numbers. Timestamps are ISO 8601 strings.
- Previews are non-binding and do not hold inventory. The server rechecks
  price, availability, booking version, cutoff, and payment requirements when
  the request is submitted.
- A stale or expired preview must be discarded. Re-run the preview before
  retrying; do not reuse its token.
- Generate a UUID `idempotencyKey` for every mutation and reuse the same key
  only when retrying the exact same operation.
- A disabled feature returns a service-unavailable response. The frontend
  should show a temporary-unavailable state and avoid repeated automatic
  retries.

## Preferred customer workflow

The preferred customer journey is:

```text
Booking reference + email
        ↓
Request OTP → Verify OTP → short-lived management session
        ↓
View policy → choose cancellation or amendment
        ↓
Preview → show exact fee, refund, balance, and payment choices
        ↓
Submit request for staff approval
        ↓
Refresh request status
        ├─ APPROVED / REJECTED / EXPIRED
        └─ AWAITING_PAYMENT → submit proof → wait for staff review
```

### 1. Start the management session

Request an OTP:

```http
POST /public/booking-management/otp
Content-Type: application/json
```

```json
{
  "bookingReference": "MUNI-A1B2C3D4E5F60708",
  "email": "guest@example.com"
}
```

The endpoint returns `202`. Then verify the six-digit OTP:

```http
POST /public/booking-management/otp/verify
Content-Type: application/json
```

```json
{
  "bookingReference": "MUNI-A1B2C3D4E5F60708",
  "email": "guest@example.com",
  "otp": "012345"
}
```

The `200` response contains:

```json
{
  "managementToken": "<64-character-token>",
  "expiresAt": "2030-01-01T00:15:00.000Z"
}
```

If the token expires, restart the OTP flow. Do not expose whether a booking
reference exists in an error message or UI.

### 2. Load policy and build the change form

Load the current fee policy:

```http
GET /public/booking-management/fee-policy
Authorization: Bearer <managementToken>
```

The response contains `bookingChangeFee`, `bookingCancellationFee`,
`currency: "PHP"`, and `approvalRequired: true`.

Create a preview:

```http
POST /public/booking-management/preview
Authorization: Bearer <managementToken>
Content-Type: application/json
```

Cancellation:

```json
{
  "kind": "CANCELLATION"
}
```

Amendment:

```json
{
  "kind": "AMENDMENT",
  "paymentOption": "DOWNPAYMENT",
  "refundTiming": "CHECK_IN_DAY",
  "details": {
    "packageId": "a397bdf8-32ec-4d98-a6a8-48d93564934c",
    "startDate": "2030-01-15",
    "endDate": "2030-01-17",
    "guestCount": 4,
    "firstName": "Guest",
    "lastName": "Person",
    "email": "guest@example.com",
    "phone": "+639171234567",
    "specialRequests": null,
    "selectedExtras": [],
    "voucherCode": null
  }
}
```

For amendments:

- Always present `FULL` and `DOWNPAYMENT` as explicit choices when both are
  available. The saved booking deposit percentage determines the downpayment.
- For `DOWNPAYMENT`, the server requires only the configured downpayment
  percentage of the revised booking amount, less payments already available.
  A confirmed amendment can still have a balance due; check-in remains blocked
  until the booking is fully settled.
- An amendment must change at least one booking or pricing value. A preview
  with no effective change is rejected with `409`; do not submit an unchanged
  booking as an amendment.
- Send `refundTiming` only when the preview returns refund timing choices.
  `NOW` means staff may record the refund immediately; `CHECK_IN_DAY` returns
  a later `refundDueAt` on the saved settlement.
- Do not calculate accepted amounts in the frontend. Use the server response.

The preview response includes:

| Field                    | Frontend meaning                                           |
| ------------------------ | ---------------------------------------------------------- |
| `previewToken`           | Required to submit this exact preview.                     |
| `expiresAt`              | Preview expiry; disable or refresh after expiry.           |
| `bookingVersion`         | Version used for stale-booking protection.                 |
| `proposal`               | Proposed amendment snapshot, or `null` for cancellation.   |
| `feeQuote`               | Fee version `2` and the complete financial calculation.    |
| `maximumRefund`          | Maximum refund before the selected outcome is approved.    |
| `balanceDue`             | Current balance represented by the preview.                |
| `paymentOption`          | Selected `FULL` or `DOWNPAYMENT`, or `null`.               |
| `depositPercentage`      | Saved booking deposit percentage for an amendment.         |
| `requiredPayment`        | Payment required for the selected option.                  |
| `paymentShortfall`       | Additional payment needed before the amendment can settle. |
| `fullPaymentAmount`      | Full accepted payment amount for a gated amendment.        |
| `acceptedPaymentAmounts` | Server-approved amounts the customer may submit.           |
| `refundTimingOptions`    | Available refund choices.                                  |
| `refundTiming`           | Selected refund timing, or `null`.                         |
| `submissionEligibility`  | `{ canSubmit, reason, cutoffAt, serverNow }`.              |

If `submissionEligibility.canSubmit` is `false`, disable submission and explain
the cutoff. The server repeats this check, so the frontend must handle a late
`409` even after an earlier eligible preview.

### 3. Submit the request

After showing the final preview and collecting the customer reason, submit:

```http
POST /public/booking-management/requests
Authorization: Bearer <managementToken>
Content-Type: application/json
```

```json
{
  "previewToken": "<preview-token>",
  "acknowledgeFees": true,
  "reason": "We would like to move our stay.",
  "idempotencyKey": "d629857b-f83f-4a26-83c4-8da9ca947dc2"
}
```

The selected payment and refund choices are bound to the preview token; they
are not sent again in this request. On success, show the request reference and
the staff-review state rather than claiming that the booking has already
changed.

Load request history with:

```http
GET /public/booking-management/requests?page=1&limit=20
Authorization: Bearer <managementToken>
```

The optional `status` query accepts `PENDING`, `AWAITING_CONTACT`,
`AWAITING_PAYMENT`, `APPROVED`, `REJECTED`, `WITHDRAWN`, `SUPERSEDED`, and
`EXPIRED`.

Allow withdrawal only for an unresolved request where the server accepts the
operation:

```http
POST /public/booking-management/requests/:changeId/withdraw
Authorization: Bearer <managementToken>
```

### 4. Handle request states

| State              | Customer behavior                                                                 |
| ------------------ | --------------------------------------------------------------------------------- |
| `PENDING`          | Show “submitted for staff review”; allow refresh and eligible withdrawal.         |
| `AWAITING_CONTACT` | Show that staff needs contact or clarification; do not promise approval.          |
| `AWAITING_PAYMENT` | Show the payment deadline and accepted amounts; keep the original booking active. |
| `APPROVED`         | Show the final result and any refund obligation or due date.                      |
| `REJECTED`         | Show the guest-safe rejection message and allow a new preview if appropriate.     |
| `EXPIRED`          | Show that the payment/request window expired; require a fresh preview.            |
| `WITHDRAWN`        | Show the request as closed.                                                       |
| `SUPERSEDED`       | Show it as historical and direct the customer to the newer request.               |

### 5. Pay an approved amendment when required

When staff approves an amendment that requires additional payment, the request
becomes `AWAITING_PAYMENT`. The proposed inventory is held, but the original
booking remains active until payment proof is approved.

Submit payment proof only after refreshing the request and confirming that it
is still `AWAITING_PAYMENT` and before `paymentDueAt`:

```http
POST /public/booking-management/requests/:changeId/payment-submissions
Authorization: Bearer <managementToken>
Content-Type: multipart/form-data
```

Required form fields:

- `file`: payment proof image; the API requires one image upload.
- `amount`: exactly one value from `acceptedPaymentAmounts`, as a decimal
  string.
- `externalReference`: payment reference, 1–150 characters.
- `idempotencyKey`: optional UUID, recommended for retry safety.

After submission, refresh the request and payment status. Staff approval of the
proof finalizes the amendment and changes it to `APPROVED`. Staff rejection
releases the temporary hold and changes it to `REJECTED`. A late, duplicate, or
wrong-amount submission must be rendered as a recoverable error requiring a
fresh request refresh.

## Preferred staff/admin workflow

The preferred staff journey is:

```text
Configure policy
      ↓
Review guest request queue → open request detail
      ↓
Approve with exact refund/reason OR reject with guest-safe message
      ↓
If AWAITING_PAYMENT: review payment-proof queue
      ↓
Approve proof → amendment finalizes
or reject proof → temporary hold releases
      ↓
If a refund is owed: record it through the payment refund flow
```

### 1. Configure booking-management policy

Settings endpoints require staff authentication:

```http
GET /settings
Authorization: Bearer <staff-access-token>
```

Permission: `settings:read`.

Update only the changed fields:

```http
PATCH /settings
Authorization: Bearer <staff-access-token>
Content-Type: application/json
```

Booking-management settings are:

| Field                               | Valid range / behavior    |
| ----------------------------------- | ------------------------- |
| `bookingChangeFee`                  | Decimal string.           |
| `bookingCancellationFee`            | Decimal string.           |
| `bookingChangeCutoffDays`           | Whole number, `0`–`365`.  |
| `bookingCancellationCutoffDays`     | Whole number, `0`–`365`.  |
| `bookingChangePaymentWindowMinutes` | Whole number, `1`–`1440`. |

Permission: `settings:update`. Policy changes affect new previews and new
payment gates only. Existing requests retain their saved cutoff and
`paymentDueAt` values.

### 2. Review guest booking-change requests

List the queue:

```http
GET /booking-change-requests?page=1&limit=20&status=PENDING
Authorization: Bearer <staff-access-token>
```

Permission: `reservations:review_requests`.

Open a request:

```http
GET /booking-change-requests/:changeId
Authorization: Bearer <staff-access-token>
```

The response includes the saved proposal, `feeQuote` version `2`, payment
fields, cutoff data, guest-safe message, and settlement information. Treat
`bookingVersion`, `paymentDueAt`, and status as server state; do not infer them
from the original booking screen.

Approve a guest request:

```http
POST /booking-change-requests/:changeId/approve
Authorization: Bearer <staff-access-token>
Content-Type: application/json
```

```json
{
  "internalReason": "Availability and payment reviewed.",
  "guestMessage": "Your requested booking change was approved.",
  "agreedRefundAmount": "500.00",
  "idempotencyKey": "d629857b-f83f-4a26-83c4-8da9ca947dc2"
}
```

Optional fields are `waiveFee` and, when waiving a fee, `waiverReason`.
Permission: `reservations:review_requests`.

- An amendment with no additional payment becomes `APPROVED`.
- An amendment requiring additional payment becomes `AWAITING_PAYMENT` and
  receives `paymentDueAt`.
- A cancellation approval does not pay a refund automatically.

Reject a request:

```http
POST /booking-change-requests/:changeId/reject
Authorization: Bearer <staff-access-token>
Content-Type: application/json
```

```json
{
  "internalReason": "Requested dates are unavailable.",
  "guestMessage": "We could not approve the requested change."
}
```

Do not expose `internalReason` to the customer. Return or display only the
guest-safe message.

Staff may use the same reject route to cancel an open request that is blocking
the booking, including an amendment in `AWAITING_PAYMENT`. The backend releases
any temporary amendment inventory hold and records the request as `REJECTED`;
the original booking remains unchanged. A `REVISION_HOLD` in
`AWAITING_CONTACT` is cancelled through:

```http
POST /reservations/:reservationId/revision-hold/:changeId/dismiss
Authorization: Bearer <staff-access-token>
Content-Type: application/json
```

Both actions require an internal reason and a guest-safe message. They do not
cancel the reservation itself.

### 3. Review payment proof for a gated amendment

Booking-change payment proof uses the shared staff payment-review queue; there
is no separate admin payment endpoint:

```http
GET /payment-submissions?status=PENDING&page=1&limit=20
GET /payment-submissions/:submissionId
Authorization: Bearer <staff-access-token>
```

Permission: `payments:review`.

Filter or label records with a non-null `bookingChangeId`. Before approving,
confirm that:

- the linked booking change is still `AWAITING_PAYMENT`;
- the submission is before `paymentDueAt`;
- the amount equals the saved required or full payment amount;
- the external reference and short-lived private proof URL are reviewable.

Approve proof by selecting the receiving account:

```http
POST /payment-submissions/:submissionId/approve
Authorization: Bearer <staff-access-token>
Content-Type: application/json
```

```json
{
  "paymentAccountId": "a397bdf8-32ec-4d98-a6a8-48d93564934c"
}
```

Permission: `payments:review`. Approval creates the verified payment and
finalizes the linked amendment atomically.

Staff may also record an accepted payment directly from the protected Booking
Changes detail view when the amendment is `AWAITING_PAYMENT`:

```http
POST /booking-change-requests/:changeId/payment
Authorization: Bearer <staff-access-token>
Content-Type: application/json
```

Permission: `payments:create`. The payload uses the existing staff payment
fields (`amount`, `method`, optional `paymentAccountId`, optional
`externalReference`/`note`, `receivedAt`, and `idempotencyKey`). The amount
must equal the saved required or full payment amount; non-cash methods require
the normal account and external-reference fields. Payment creation and
amendment finalization are atomic, so a successful response returns the
updated booking change.

Reject proof:

```http
POST /payment-submissions/:submissionId/reject
Authorization: Bearer <staff-access-token>
Content-Type: application/json
```

```json
{
  "reason": "The payment reference could not be verified."
}
```

Rejection releases the amendment hold. Do not manually approve the booking
change after rejecting its payment proof.

### 4. Record refunds

For an approved refund obligation, staff records the actual payout through the
existing payment refund endpoint:

```http
POST /payments/:paymentId/refunds
Authorization: Bearer <staff-access-token>
Content-Type: application/json
```

Required fields are `amount`, `method`, `reason`, and `refundedAt`.
Non-cash refunds also require `externalReference`. `BANK_TRANSFER` and
`E_WALLET` additionally require an active matching `paymentAccountId`; cash,
card, and other refunds omit it. The selected account is the resort payout
account and may differ from the original payment account. When the booking has
an outstanding settlement, include its `settlementId`. Use a UUID
`idempotencyKey`; evidence uploads use `multipart/form-data` and require that
key.

Permission: `payments:refund`.

Use `NOW` only when the staff member has recorded the immediate payout. For
`CHECK_IN_DAY`, wait until `refundDueAt`. Cancellation approval never issues a
refund automatically.

## Error and refresh behavior

- `400`: validation failure; keep the user’s form and show field-level errors.
- `401`: missing or expired management/staff authentication; restart the
  relevant authentication flow.
- `403`: authenticated staff member lacks the required permission.
- `404`: request, booking, or payment submission is no longer visible.
- `409`: stale preview, cutoff passed, payment expired, wrong amount, duplicate
  review, or a state transition that is no longer valid; refresh server state
  before offering a retry.
- `429`: rate limit; use a visible retry countdown and do not replay mutations
  with a new idempotency key.
- `503`: booking changes are disabled or a required integration is unavailable.

Never display or log bearer tokens, OTPs, private proof URLs, provider IDs,
authorization headers, idempotency fingerprints, or internal staff reasons.

## Handoff acceptance checklist

### Customer frontend

- [ ] OTP request and verification work with a memory-only management token.
- [ ] Fee policy and preview are loaded from the API.
- [ ] Amendment payment and refund choices use server-provided values.
- [ ] Submit is disabled when `submissionEligibility.canSubmit` is false.
- [ ] Request history renders every status, including `AWAITING_PAYMENT` and
      `EXPIRED`.
- [ ] Payment proof uses the change-specific endpoint and exact accepted amount.
- [ ] Stale, expired, rejected, and duplicate operations refresh state safely.
- [ ] No money, availability, or cutoff values are calculated as authority in
      the browser.

### Admin frontend

- [ ] Settings UI reads and updates all booking-management policy fields.
- [ ] Request queue supports filtering, detail, approval, rejection, and
      cancellation of payment/contact-blocked requests and
      permission failures.
- [ ] Fee quotes accept version `2` and all current booking-change statuses.
- [ ] Payment-gated amendments are clearly linked to their payment submission.
- [ ] Payment proof approval requires a receiving account and shows private
      evidence only through its short-lived URL.
- [ ] Refund recording supports settlement IDs, non-cash references, and
      idempotency.
- [ ] Internal reasons remain staff-only; guest messages are customer-safe.

The OpenAPI document and the Zod DTOs remain authoritative if this guide and
an implementation ever disagree.
