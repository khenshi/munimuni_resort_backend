# Booking change payments

Guest booking-management requests use the existing management token returned by
`POST /api/v1/public/booking-management/otp/verify`.

Before submission, call `POST /api/v1/public/booking-management/preview`.
For amendments, send `paymentOption` as `FULL` or `DOWNPAYMENT`. The response
uses the saved booking deposit percentage and returns `submissionEligibility`,
`paymentShortfall`, `fullPaymentAmount`, and `acceptedPaymentAmounts`.
When the revised package leaves an excess paid amount, send `refundTiming` as
`NOW` or `CHECK_IN_DAY`. The response exposes the same selected value and
returns both choices in `refundTimingOptions`.

Do not enable the submit action when `submissionEligibility.canSubmit` is
false. The server repeats this check when the request is submitted through
`POST /api/v1/public/booking-management/requests`.

When staff approves an amendment that needs more payment, the request becomes
`AWAITING_PAYMENT`. The original booking remains active while the proposed
inventory is held. Submit proof with the same bearer management token through:

```text
POST /api/v1/public/booking-management/requests/:changeId/payment-submissions
Content-Type: multipart/form-data
```

The form fields are `file`, `amount`, `externalReference`, and optional
`idempotencyKey`. `amount` must equal one of the server-provided
`acceptedPaymentAmounts` values. Staff approval of the proof finalizes the
amendment and changes the request to `APPROVED`; rejection releases the
temporary hold and changes it to `REJECTED`.

The payment deadline is returned as `paymentDueAt`. The guest must treat
`AWAITING_PAYMENT`, `REJECTED`, `EXPIRED`, and `APPROVED` as distinct states and
must refresh the request before retrying a payment.

Approved amendments expose the saved refund preference on the settlement. A
`NOW` refund is recorded by staff through the existing refund endpoint. A
`CHECK_IN_DAY` refund exposes `refundDueAt`; staff must record it on or after
that time, and check-in remains blocked while the settlement is outstanding.
Cancellation approval does not issue money automatically: staff approves or
declines the request first, then records any approved refund separately.

Staff configures these policies through the existing settings endpoints:

- `bookingChangeCutoffDays` and `bookingCancellationCutoffDays` control how
  many whole days before check-in new requests stop being accepted;
- `bookingChangePaymentWindowMinutes` controls the payment window after staff
  approves a payment-gated amendment.

These settings affect new previews or payment gates only. Each submitted
request stores the cutoff used for its eligibility decision, and each payment
gate stores its own `paymentDueAt`.
