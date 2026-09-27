# Current Plan: Revised Booking and Payment Flow

**Status:** Implemented in reviewable commits on 2026-09-26.

## Goal

Allow customers to reserve with full payment or a configurable downpayment,
hold inventory immediately when proof is submitted, require full settlement
before check-in, preserve proof/payment history, record staff-approved arrival
additions, and expose rental payments through the centralized payment ledger.

## Implemented behavior

- Checkout and payment proof are submitted together. The system creates a
  `BookingPaymentRequest` in `PENDING_REVIEW` and immediately holds inventory.
- Approval converts the hold into a `CONFIRMED` reservation. Full-payment
  requests are `PAID`; downpayment requests are `PARTIALLY_PAID` until settled.
- Rejection releases the initial hold immediately and preserves the proof
  record. A later balance-proof rejection keeps an already-confirmed slot.
- `ResortSetting.reservationDownpaymentPercentage` is configurable and is
  snapshotted per booking.
- Online balance proofs must settle the entire outstanding balance. Front-desk
  cash may be recorded in multiple entries; online staff entries require a
  payment reference.
- Arrival additions are directly accepted by staff after in-person validation.
  Accepted additions are immutable charge lines; declined requests are
  audit-only and have no pending charge state.
- Payments identify their purpose (`RESERVATION_INITIAL`,
  `RESERVATION_BALANCE`, `RESERVATION_ADDITIONAL`, or `EQUIPMENT_RENTAL`).
  Existing rental receipts are linked into the central ledger.
- Check-in includes approved additional charges in the balance calculation and
  requires a zero balance. Rental issuance remains payment-first and atomic.

## API and contract changes

- Booking quotes and payment requests expose full-payment/downpayment options,
  configured percentage, and required initial amount.
- Payment responses expose purpose and related additional/rental target IDs.
- Added staff arrival-addition routes under
  `/reservations/:id/additional-charges` and decline audit handling.
- Updated proof/payment DTOs, serialized responses, Swagger examples, audit
  actions, and the frontend integration guide.

## Migrations

- `20260926020000_revised_booking_payments`
- `20260926030000_reservation_additional_charges`
- `20260926040000_centralize_rental_payments`

Migrations backfill the configurable setting, payment purposes, additional
charge tables, and legacy rental receipts without deleting financial history.
The central rental-payment migration explicitly makes `payments.reservation_id`
nullable before importing legacy rental receipts, because rental transactions
are linked through `equipment_rental_id` instead.

## Verification

- `npm run lint` passed.
- `npm test -- --runInBand` passed: 53 suites, 425 tests.
- `npm run build` passed.
- `npm run test:e2e -- --runInBand` passed: 26 suites, 144 tests. The command
  required local loopback networking permission in this environment.
- Docker-backed migration deployment passed against the isolated test database:
  all 34 migrations applied successfully, including the corrected rental-ledger
  migration.

## Failed migration recovery

For a database that recorded
`20260926040000_centralize_rental_payments` as failed, first confirm the failed
PostgreSQL transaction rolled back and that its new columns/indexes are absent.
Then mark only that failed migration as rolled back and redeploy with the
corrected SQL:

```sh
npx prisma migrate resolve --rolled-back 20260926040000_centralize_rental_payments
npx prisma migrate deploy
```

Do not mark the migration applied unless the rental backfill and link update
completed successfully. If partial DDL remains, reconcile it against the
database backup before retrying rather than applying the migration blindly.

## Assumptions and deferred work

- Online payments remain manual proof/reference workflows; no provider or
  webhook integration is included.
- Arrival additions do not create pending/rejected charge rows. A decline is
  retained only in the append-only audit log.
- Rental issuance keeps the existing atomic payment-before-release contract;
  a separate unpaid preparation record is deferred.
