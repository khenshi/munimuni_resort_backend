# Frontend Integration Guide — Unified Staff Bookings

**Updated:** 2026-10-16 (Asia/Manila)
**Status:** backend contract implemented

This is a staff-frontend contract. The backend changes are implemented and
verified locally; deploy the backend before running frontend QA against a live
environment.

Use the authenticated route:

```text
GET /api/v1/bookings
```

The route requires `reservations:read`. It returns one deterministic page that
combines confirmed reservations and customer payment requests that are still
unapproved. Approved requests linked to a reservation are omitted so the same
booking appears once.

Replace the staff Reservations list request with this unified route. The older
`GET /api/v1/reservations` route remains reservation-only and does not include
pending customer payment requests.

Supported query fields are `page` (default `1`), `limit` (default `20`, max
`100`), `source` (`ALL`, `RESERVATION` or `BOOKING_PAYMENT_REQUEST`), `status`,
`type` (`DAY_TOUR` or `OVERNIGHT`), `from`, `to`, and `search`. Date filters
match the saved start date. Search covers reservation/request references,
package names, contact names, contact email/phone and a request's external
payment reference.

The unified `status` is a display projection and is separate from persisted
reservation status:

```text
PENDING
NEEDS_RECONCILIATION
REJECTED
CONFIRMED
CHECKED_IN
CHECKED_OUT
CANCELLED
```

Use `source`, `reservationStatus`, `requestStatus` and `verificationState` to
choose actions. Reservation lifecycle values are only `CONFIRMED`,
`CHECKED_IN`, `CHECKED_OUT` and `CANCELLED`. `PENDING`,
`NEEDS_RECONCILIATION` and request `REJECTED` belong to the payment request
projection, not the reservation enum.

Each row has a stable source-qualified `key`, nullable `reservationId` and
`bookingPaymentRequestId`, a reference, saved package/stay/contact summaries,
`units`, `inventoryHeld`, `paymentOption`, `requiredInitialAmount`, and
decimal-string money fields. Pending submitted money is returned as
`submittedAmount`; `paymentSummary` and `balanceDue` are `null` until a
reservation exists. No private payment-proof URL is included in this list.

Reservation rows return `paymentSummary` with `paidAmount`, `refundedAmount`,
`netPaidAmount`, `balanceDue`, and `state` (`UNPAID`, `PARTIALLY_PAID`,
`PAID`, or `REFUNDED`). The merged order is `createdAt` descending with the
source-qualified `key` as the tie-breaker. `pagination` returns `page`,
`limit`, `total`, and `totalPages`.

Representative pending-request response:

```json
{
  "data": [
    {
      "key": "booking-payment-request:<request-uuid>",
      "source": "BOOKING_PAYMENT_REQUEST",
      "id": "<request-uuid>",
      "reservationId": null,
      "bookingPaymentRequestId": "<request-uuid>",
      "reference": "PAYREQ-A1B2C3D4E5F60708",
      "status": "PENDING",
      "reservationStatus": null,
      "requestStatus": "PENDING_REVIEW",
      "verificationState": "PENDING_REVIEW",
      "paymentOption": "FULL",
      "requiredInitialAmount": "1200.00",
      "submittedAmount": "1200.00",
      "paymentSummary": null,
      "balanceDue": null,
      "inventoryHeld": true,
      "units": [],
      "package": { "id": "<package-uuid>", "name": "Basic Day Tour", "type": "DAY_TOUR", "pricingMode": "PER_PERSON" },
      "stay": { "startDate": "2026-10-05", "endDate": "2026-10-05", "guestCount": 2 },
      "contact": { "firstName": "Maria", "lastName": "Santos", "email": "maria@example.com", "phone": "+639171234567" },
      "createdAt": "2026-10-03T09:00:00.000Z",
      "submittedAt": "2026-10-03T09:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

Use these action rules:

| Display status | Allowed list actions |
| --- | --- |
| `PENDING` | View payment detail, approve, reject, or reassign held units |
| `NEEDS_RECONCILIATION` | View and follow the existing reconciliation workflow; do not approve or reassign |
| `REJECTED` | View history only |
| Reservation status | Use reservation actions from the reservation detail contract |

Approval and rejection remain separate review mutations:

```text
POST /api/v1/booking-payment-requests/:id/approve
{ "paymentAccountId": "<receiving-account-uuid>" }

POST /api/v1/booking-payment-requests/:id/reject
{ "reason": "Payment proof could not be verified" }
```

Approval creates the confirmed reservation and initial payment atomically. The
request row then disappears from this list because it is linked to that
reservation.

For pending requests with held units, staff with `reservations:assign` may
replace the saved unit assignment through:

```text
PUT /api/v1/booking-payment-requests/:id/assignments
```

The payload uses the existing `assignments` shape with each saved
`accommodationTypeId` and its exact `unitIds`. The backend validates the saved
snapshot requirements, active unit/type matching, overlap, overdue occupancy,
and concurrent review actions. It keeps the review hold until approval or
rejection. Reassignment does not verify payment and is rejected for approved,
rejected or reconciliation requests.

Example payload:

```json
{
  "assignments": [
    {
      "accommodationTypeId": "<accommodation-type-uuid>",
      "unitIds": ["<unit-uuid>"]
    }
  ]
}
```

The request must include every saved accommodation requirement exactly once.
Validation failures return `400`; unavailable units or a request that is no
longer eligible for reassignment return `409`.

Payment-proof detail and approval/rejection remain on the existing
`/api/v1/booking-payment-requests` routes and retain their `payments:review`
guard.
After approval, refresh the unified list; the request row is replaced by its
linked confirmed reservation.

Reservation status updates no longer support generic confirmation or rejection:

```text
PATCH /api/v1/reservations/:id/status
{
  "status": "CANCELLED",
  "cancellation": {
    "previewToken": "<64-character-preview-token>",
    "internalReason": "Guest requested cancellation",
    "guestMessage": "Your cancellation has been processed.",
    "agreedRefundAmount": "0.00",
    "idempotencyKey": "<uuid>"
  }
}
```

The cancellation object comes from the existing booking-change preview and
settlement workflow. Do not render a second customer-booking confirmation
action for reservation rows.
