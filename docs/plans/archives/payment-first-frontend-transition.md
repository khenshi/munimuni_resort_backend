# Payment-first frontend transition

Part 4 contract replaces new unpaid booking creation. Customer and staff
frontends must adopt these changes together with the backend release.

## New bookings

1. Keep package availability and `POST /api/v1/public/reservations/quote`.
   Quotes remain non-binding and do not persist a checkout or reserve inventory.
   Read `payment.fullPaymentRequired=true` and `payment.requiredAmount`, which
   equals `pricing.totalAmount`. The quote no longer returns `deposit` or
   `paymentWindowHours`; remove deposit choices and payment countdowns.
2. Collect checkout/contact details and exactly one private proof image.
   Submit them together to `POST /api/v1/public/booking-payment-requests` using
   multipart fields documented in the [prerequisite plan](./plan-15a-full-payment-and-minute-booking-holds.md).
   Send `quotedTotalAmount` from the quote, the full claimed `amount`, and a UUID
   `idempotencyKey`. Retain the key for identical retries; changed booking or proof
   requires a fresh key. Never initiate a booking before proof submission.
3. A 201 response is a review request, not a confirmed reservation. Show
   `PENDING_REVIEW` with `inventoryHeld=true` as awaiting staff verification.
   Its hold has no countdown or automatic review expiry. Save its `PAYREQ-...`
   reference and look up using JSON `reference` and matching `email` at
   `POST /api/v1/public/booking-payment-requests/lookup`.
4. `REQUIRES_RECONCILIATION` with `inventoryHeld=false` means no slot is held.
   Explain price change, amount mismatch, or unavailable inventory using the
   returned conflict. Staff must resolve the claimed transfer; do not promise
   a booking, automatic refund, or silently substitute dates/units.
5. Staff with `payments:review` list/detail requests at `/api/v1/booking-payment-requests`.
   After checking the proof and verifying the full saved total, approve at
   `POST /api/v1/booking-payment-requests/:id/approve`. Approval returns the
   original confirmed reservation/payment links on retries. Reconciliation
   requests cannot directly be approved.
6. `APPROVED` provides the confirmed `bookingReference`. Use existing reservation
   lookup thereafter. New bookings report compatibility deposit snapshots of
   100% and the full amount, with `deposit.paymentDeadline=null`; handle null in
   customer and staff displays. `inventoryHeld=false` on an approved request
   refers to the provisional request hold, whose ownership became the booking.
7. Rejection requires a nonempty reason at `POST .../:id/reject`. It releases
   the request hold and preserves proof. A fresh checkout after rejection needs
   new pricing/availability checks and a fresh idempotency key.

Staff entering a booking on a customer's behalf must use this same combined
checkout/proof flow and have authorized staff review the full payment. A
`reservations:create` grant does not verify money or bypass `payments:review`.
No new separate cash/offline booking API or permission is introduced in this part.

## Retired and preserved routes

- `POST /api/v1/public/reservations` and `POST /api/v1/reservations` now return
  410 Gone and point to combined submission. Swagger marks both deprecated and
  removes their creation success contracts. The staff route retains its existing
  authentication/`reservations:create` guard; unauthorized calls remain 401/403.
  Neither route writes a booking, guest profile, payment, or hold.
- Existing reservation lookup/read, occupants, assignments, status/notes, ledger,
  refunds, legacy proof submission/lookup/review, and pending deadline extension
  remain available. Historical pending reservations retain their original deposit,
  proof pause, confirmation, and expiration policy. No history is rewritten or
  bulk-expired by cutover.
- `GET /api/v1/settings` now returns only `dayTourDailyCapacity` and `updatedAt`.
  `PATCH` accepts only capacity. Retired deposit/window fields and unknown fields
  return 400 even alongside valid capacity; remove their admin controls.
  Legacy database setting columns are retained but unused/unexposed. Historical
  reservation snapshots remain authoritative; no Part 4 data migration is needed.

## Release requirements

Deploy coordinated frontend contract changes and apply the three additive
prerequisite migrations before running the updated backend. They are not yet
applied by this implementation. Preserve old booking data and test actual
PostgreSQL overlap, capacity locking, and concurrent submit/review behavior in a
nonproduction environment before rollout; repository tests mock persistence.
Private proof URLs expire after five minutes; refresh detail/lookup for access.
A 502 from signing after commit can be retried with the same submission key or
review action without creating duplicates. Do not treat provider response failure
as evidence that committed payment history or inventory disappeared.

## Milestone 15 Part 1 schedule additions

Settings now also return/accept `overnightCheckInTime`, `overnightCheckOutTime`,
`dayTourCheckInTime`, and `dayTourCheckOutTime`. Use 24-hour `HH:mm`; defaults are
14:00/12:00 and 08:00/17:00. Day-tour arrival must precede departure; partial edits
are checked against stored values. Deposit/window fields remain retired.

Read `schedule` on quotes/reservations and `booking.schedule` on payment requests.
It contains `checkInTime`, `checkOutTime`, `timezone=Asia/Manila`,
`scheduledCheckInAt`, and `scheduledCheckOutAt` (ISO UTC). Display these as scheduled
policy times, not actual attendance. Day-tour departure is on its service date;
overnight departure is on booked endDate. Quotes use current settings, while
submission saves policy and approval preserves it through settings changes.

Apply `20260912003000_stay_time_policy` before this backend release. It initializes
historical booking policy clocks using fixed approved defaults and does not change
booking dates/status/money or fabricate arrival/departure. Existing version 1
review requests retain their JSON and use the same fixed clocks. Check-in/out
routes are still absent; timing enforcement belongs to later lifecycle parts.

## Milestone 15 Part 2 lifecycle foundation

Reservation read/lookup now includes `lifecycle` with nullable `checkedInAt` and
`checkedOutAt`. Staff reads include nullable check-in/out actor IDs in the same
object; public reads strip those IDs. Treat null as no recorded attendance.
Lists and guest history accept CHECKED_IN/CHECKED_OUT. Generic status mutation
still rejects these targets; dedicated actions are not yet available.

Apply the ordered lifecycle-state and foundation migrations before this backend
release. They add null metadata/current occupancy persistence and action
permissions without rewriting history. New permissions are reservations:check-in
and reservations:check-out; they are not a substitute for payments or guest-edit
permissions. Active occupancy queries and lifecycle actions arrive in Part 3.
