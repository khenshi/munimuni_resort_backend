# Frontend Integration Guide — Payment Deadline Removal

**Updated:** 2026-10-16 (Asia/Manila)
**Status:** Finished — admin frontend implemented

This guide covers only the recent removal of reservation payment deadlines and
the `EXPIRED` reservation status. It is a breaking frontend contract change.
The project is development-only with a disposable database, so reset and reseed
the database before frontend QA. Do not preserve compatibility code for the
old schema or old response values.

Use the backend base URL and `/api/v1` prefix. Dates use `YYYY-MM-DD`, times
use `HH:mm` in `Asia/Manila`, and money values are decimal strings with two
fractional digits.

## Removed contract

Remove these fields from frontend models, API adapters, forms, tables, detail
views, fixtures and persisted client state:

- `paymentDeadline`
- `expiredAt`
- `reservationPaymentWindowHours`
- `BookingPaymentRequest.method`

Remove the staff deadline-exten  sion request:

```text
POST /api/v1/reservations/:id/payment-deadline
```

Also remove deadline countdowns, deadline badges, payment-extension dialogs,
automatic expiry timers and client-side cancellation based on elapsed time.

The backend no longer emits these notification or audit values:

- `BOOKING_EXPIRED`
- `PAYMENT_DEADLINE_CHANGED`
- `reservation.expired`
- `reservation.payment_deadline_extended`

Do not include these values in frontend enums, filters, labels or test fixtures.
For approved booking payment requests, use the saved receiving-account snapshot
for staff-facing classification details; the booking request itself no longer
stores or returns a payment method.

## Current reservation statuses

The only supported reservation statuses are:

```text
PENDING
CONFIRMED
CHECKED_IN
CHECKED_OUT
REJECTED
CANCELLED
```

Remove `EXPIRED` from all status unions, filters, badges, charts and route
guards. Never synthesize `EXPIRED` or `CANCELLED` from a client timer; render
the status returned by the backend. There is no automatic reservation expiry.

## Booking payment flow

Customer bookings continue to use:

```text
POST /api/v1/public/booking-payment-requests
```

The multipart request still accepts:

```text
paymentOption: FULL | DOWNPAYMENT
```

If omitted, the backend uses `FULL`. Keep the existing booking details, quote,
proof file, external reference and idempotency rules.

The response continues to expose the server-calculated payment values:

- `paymentOption`
- `downpaymentPercentage`
- `requiredInitialAmount`
- `amount`
- `paymentSummary.balanceDue`
- `deposit.satisfied`

Display these values from the response. Do not calculate the required amount or
create a payment deadline from catalog data.

## Downpayment handling

When `paymentOption` is `DOWNPAYMENT`:

1. Show the submitted initial payment and the current `balanceDue`.
2. Explain that the remaining balance may be paid onsite before checkout.
3. Customers may also submit the remaining balance online through:

   ```text
   POST /api/v1/public/reservations/payment-submissions
   ```

4. Refresh the authoritative reservation/payment response after every payment
   submission.
5. Never show a payment due date or cancel the booking because the balance is
   still outstanding.

For staff-recorded onsite payments, use:

```text
POST /api/v1/reservations/:id/payments
```

This requires `payments:create`. Refresh the reservation detail and payment
history after the response.

An outstanding balance still blocks stay operations. Readiness responses report
`PAYMENT_DUE`; check-in and checkout should remain unavailable until the server
reports a zero balance and no other blockers.

## Frontend implementation checklist

- Regenerate API types from the current Swagger document.
- Remove deadline and expiry fields from TypeScript/Zod schemas.
- Remove `EXPIRED` from all status unions and UI state machines.
- Remove deadline-related actions, timers, filters and notification handling.
- Update reservation detail pages to show `balanceDue` instead of a due date.
- Keep full-payment and downpayment booking choices.
- Add UI for paying or recording the remaining balance without a deadline.
- Update mocks, fixtures, snapshots and tests to use only current statuses.
- Verify that no request is sent to `/payment-deadline`.
- Verify that no browser storage or client cache retains removed fields.

## QA scenarios

Test the following against a freshly reset and seeded database:

1. Submit and review a `FULL` online booking.
2. Submit and review a `DOWNPAYMENT` online booking.
3. Display a non-zero `balanceDue` without a payment deadline.
4. Record or submit the remaining balance and verify the refreshed summary.
5. Confirm that check-in/check-out stays blocked while `PAYMENT_DUE` exists.
6. Verify reservation lists and filters use only the six current statuses.
7. Verify no expiry countdown, expired badge or deadline-extension action is
   rendered.

## Rollout order

1. Apply the backend migrations and run the disposable reset/seed command.
2. Regenerate frontend API types and update shared payment/status models.
3. Deploy the frontend changes with the updated backend contract.
4. Run the QA scenarios above against the reset database.

The old database shape and old enum values are not supported after this
rollout. Migration files may retain one-time conversion SQL, but those legacy
names are not part of the runtime API or frontend contract.
