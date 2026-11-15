# Resetting a development/testing database

The repeatable command is `npm run db:reset:testing`. It erases all application
records and recreates test fixtures. It retains Prisma migration history and
does not change the schema. Apply migrations first. Use Node.js 22–24.

Only use a dedicated development/test database. Stop the API, workers, and
other database writers before resetting. Existing accounts, sessions, bookings,
payments, and staff records will be replaced. Demo login accounts are listed in
[test accounts](./test-accounts.md); no bootstrap administrator secrets are
required by this command.

## Seed responsibilities

- `prisma/reset-testing.ts` contains the complete operational testing dataset,
  including catalog, client booking requests, shared evidence, walk-ins,
  equipment rentals, HRIS, and housekeeping scenarios.
- `prisma/foundation-seed.ts` contains permissions, roles, default grants, and
  default resort settings. `npm run seed:foundation` runs it independently.
- `prisma/accounts-seed.ts` contains bootstrap and demo account helpers.
  `npm run seed:accounts:bootstrap` uses existing environment credentials;
  `npm run seed:accounts:demo` uses the documented development credentials.
- `npm run prisma:seed` runs foundation and bootstrap account seeding together;
  it does not create demo operational data. Account-only commands require
  foundation roles to exist first.

The reset reuses foundation and demo account helpers inside its single
transaction. Any fixture, gallery restoration, or coverage failure rolls back
all application data changes. The reset does not create the configured
bootstrap account. A production database must not receive this reset or
known-password demo accounts. A deployed database explicitly designated as
disposable development/test data may use this guarded workflow.

## Run

Point `DIRECT_URL` at the intended test database through your local environment
or `.env`. Do not place credentials in commands or documentation.

```sh
npm run db:reset:testing -- --preview
```

The preview prints `hostname/database` without connecting. Copy that exact
value into `TEST_DATABASE_RESET_TARGET` below. Confirm that it identifies your
test database before applying migrations or resetting.

```sh
npm run prisma:migrate:deploy
NODE_ENV=development TEST_DATABASE_RESET=YES TEST_DATABASE_RESET_TARGET='hostname/database' npm run db:reset:testing
```

For presentation fixtures, set `DEMO_BASE_DATE` to a strict `YYYY-MM-DD`
value. It defaults to the current Manila date and is shown by both preview and
the completed reset report:

```sh
DEMO_BASE_DATE=2026-12-01 npm run db:reset:testing -- --preview
DEMO_BASE_DATE=2026-12-01 NODE_ENV=development TEST_DATABASE_RESET=YES TEST_DATABASE_RESET_TARGET='hostname/database' npm run db:reset:testing
```

Booking, check-in/check-out, rental, HRIS, housekeeping, and related historical
fixture dates use the selected date. Active checkout holds remain relative to
the actual reset time so they are valid when the seed completes. Invalid
calendar dates are rejected.

The acknowledgement is a guard against accidental invocation, not a reliable
way to detect a production Neon branch. You must select the correct branch.
Do not use `prisma migrate reset`: that would erase the gallery metadata before
this command can preserve it. On a new database, run migrations and this command
directly; the ordinary seed is unnecessary.

## Photos

The reset reads every current package, accommodation-type, and equipment-type
gallery row inside the reset transaction. It preserves delivery URLs, image
dimensions, formats, sizes, and text. It restores images to seeded records with
the same name when possible; otherwise it attaches them to the first seeded
record in that category. Positions and cover flags are rebuilt consistently.
Catalog IDs and original catalog-to-image associations are not guaranteed to
survive because the catalog itself is replaced.

Restored images use synthetic provider identifiers so deleting a fixture photo
through the API does not target the original Cloudinary asset. The command
never calls Cloudinary to upload, delete, or enumerate assets. An asset that is
only in Cloudinary, without a current gallery row, cannot be discovered by the
reset. Empty galleries receive the existing seed's public sample photo URLs.
Private payment proofs are synthetic fixtures; they are not usable receipts.
Their original Cloudinary bytes are untouched, but original proof records are
removed with the other test data.

## Fixture coverage

The fixtures include every application table, all Prisma enum values, and the
documented string lifecycle statuses for employment, attendance, leave,
corrections, notifications, HRIS requests, and booking changes. Every value in
each status/lifecycle field has at least two records; valid non-status enum
values are covered globally.
The command checks these before committing and prints table counts and the
number of retained gallery rows. Missing coverage or a failed insertion rolls
back the entire reset, including the original gallery metadata.

Scenarios include all reservation, checkout-hold and proof-review statuses,
including active, expired and converted holds plus late and amount-mismatch
rejections. Active/inactive catalogs, maintenance/retired assets, both equipment
tracking modes, every rental pricing mode, occupied and returned equipment,
extensions, unpaid extra rental charges, refunds and voids, additional stay
charges, housekeeping task priorities/statuses, material movement types,
linked/unlinked and ended staff, roster revisions, recorded/pending/incomplete
attendance, and reviewed leave/correction requests. Dates follow the current
Manila date or `DEMO_BASE_DATE` so fixtures remain useful on subsequent resets.
Package price rules, active/inactive booking-date blocks outside the primary
demo scenarios, and room-material inspection lines are populated as well.
Retired unpaid
booking and downpayment records are explicitly legacy testing fixtures.

Notification fixtures include read/unread staff inbox entries and every email
outbox status. Their deliveries are expired or terminal and cannot send real
emails when the worker starts. Recovery fixtures contain no usable OTP or reset
token. Stop notification workers along with the API before resetting.

This is a scenario catalog, not exhaustive edge-case testing. Race conditions,
invalid requests, authorization failures, and every combination of statuses
still require tests or deliberate API actions.

## Verification state

The current worktree passes Prisma validation, formatting, lint, build, and 96
Jest suites with 1,113 tests. The schema-integrity migration applies cleanly to
a fresh disposable PostgreSQL database, and the guarded reset/reseed passes in
the disposable database, Docker database, and explicitly acknowledged Neon
development database. The full HTTP E2E run currently has four unrelated
baseline contract-suite failures in audit, housekeeping-inventory, and revenue
mock coverage; the schema-related unit and rental/booking suites pass.

The historical user-authorized configured testing database reset committed on
2026-10-02.
All 58 application tables contain data, and enum plus HRIS status coverage
checks passed. It retained 16 existing gallery rows. A separate read-only check
verified the active housekeeping role, demo password hash, linked active staff
profile `TEST-2`, enabled department, four task assignments, and 16 gallery rows.

The historical reset below predates the checkout-hold migration. The reset
workflow has also been verified against an explicitly disposable PostgreSQL
database with `DEMO_BASE_DATE=2026-12-01`; concurrent application use and full
browser workflows have not been verified.

## Normalized proof fixtures

Booking requests and balance-payment submissions create screenshots only in
`PaymentEvidence`; no request contains duplicated image metadata. Approved
proofs link their evidence to the corresponding payment. Rejected, superseded,
late and amount-mismatch proofs retain request ownership. Walk-in cash and online
reference-only scenarios have no evidence, while one online scenario has a
screenshot. Clones receive new evidence ownership and provider identifiers.

Apply `20261003020000_normalize_payment_evidence` before using these fixtures.
The migration and recovery verification script accepts only a container labelled
`codex.payment-evidence-test=true` with a populated normalized `evidence_test`
database. It creates/replaces fixed disposable database copies inside that
container, leaving the seeded source database intact:

```sh
PAYMENT_EVIDENCE_TEST_CONTAINER='approved-container-name' npm run verify:payment-evidence-normalization
```

The isolated verification run uses a local WebSocket-to-PostgreSQL proxy for the
existing Neon adapter. A plain local PostgreSQL URL alone is insufficient for
that adapter; no adapter or dependency was added to the application.

## Booking change fixtures

The operational reset also covers booking management, previews, changes,
revisions, settlements and financial adjustments. Its sample cancelled booking
has a zero agreed refund and an explicit obligation adjustment. Preview and OTP
state is expired with no usable management token; sample email uses `.invalid`.
These fixtures do not send email, upload media or demonstrate real payouts.
Run the reset only against an explicitly approved disposable target.

Housekeeping material fixtures use `CONSUMABLE` and `REUSABLE`, include both
available and in-use balance snapshots, and reconcile current holdings to the
in-use aggregate. Towels remain in a room and laundry; detergent demonstrates
partial consumption followed by an unused return.
