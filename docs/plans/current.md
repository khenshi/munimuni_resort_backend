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
- `20260927010000_reconcile_payment_housekeeping_names`

Migrations backfill the configurable setting, payment purposes, additional
charge tables, and legacy rental receipts without deleting financial history.
The central rental-payment migration explicitly makes `payments.reservation_id`
nullable before importing legacy rental receipts, because rental transactions
are linked through `equipment_rental_id` instead.
The reconciliation migration removes the temporary downpayment backfill
default and normalizes legacy housekeeping constraint/index names without
changing rows.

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
`20260926040000_centralize_rental_payments` as failed, inspect the database
before choosing a recovery path. Never run `prisma migrate reset` against a
shared or deployed database.

If the failed transaction rolled back completely and the migration's new
columns/indexes are absent, mark only that failed migration as rolled back and
redeploy with the corrected SQL:

```sh
npx prisma migrate resolve --rolled-back 20260926040000_centralize_rental_payments
npx prisma migrate deploy
```

The failed migration may instead have committed its early DDL before the
legacy rental backfill failed. If the drift report shows
`payments.equipment_rental_id`, `equipment_rental_payments.ledger_payment_id`,
the new rental-payment index/foreign key, or the simplified booking-payment
foreign key already present, do not use `--rolled-back` and do not redeploy
blindly: the migration will try to add objects that already exist. After
confirming those objects against the target database, run the idempotent
recovery tail from the repository:

```sh
npx prisma db execute \
  --file prisma/migrations/20260926040000_centralize_rental_payments/recover-partial.sql
npx prisma migrate resolve --applied 20260926040000_centralize_rental_payments
npx prisma migrate deploy
```

`prisma db execute` uses the configured `DIRECT_URL` and does not require the
`psql` client. Run the resolve command only after the recovery script succeeds;
if the migration was already marked applied, skip that resolve step.

The recovery script only makes `reservation_id` nullable, backfills and links
legacy rental receipts, and creates the final link index/foreign key. It aborts
if any legacy rental row remains unlinked. Do not mark the migration applied
unless that script completes successfully and the link check passes.

For a read-only post-recovery drift check against a deployed database, compare
the Prisma schema directly; comparing a migrations directory requires a
shadow database:

```sh
npx prisma migrate diff \
  --from-schema prisma/schema.prisma \
  --to-config-datasource \
  --exit-code
```

Do not configure a production or shared Neon database as Prisma's shadow
database.

## Assumptions and deferred work

- Online payments remain manual proof/reference workflows; no provider or
  webhook integration is included.
- Arrival additions do not create pending/rejected charge rows. A decline is
  retained only in the append-only audit log.
- Rental issuance keeps the existing atomic payment-before-release contract;
  a separate unpaid preparation record is deferred.

## Booking frontend contract repair — 2026-10-01

- Multipart checkout Swagger now includes the runtime-supported `selectedExtras`
  JSON text and optional `FULL`/`DOWNPAYMENT` payment option.
- Raised the text-field limit to 16 so complete overnight submissions fit;
  the one-file and 5 MB limits remain enforced.
- Added HTTP regression coverage for all 16 fields and Swagger field exposure.
- Verification passed: lint, 425 unit tests across 53 suites, build, and all 9
  focused checkout HTTP tests, including 16-field submission and Swagger checks.
- Deployment and live database/payment workflow verification remain pending.
  Frontend payment-option and balance-settlement work remains separate and
  awaits review of this contract repair.
