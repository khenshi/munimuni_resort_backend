# Milestone 16: On-site Equipment Rentals

## Status

Implementation approved through Part 4 on 2026-09-13. Plan `6c5fafc`,
configuration `cc6749f`, ownership/ledger foundation `4c5d109`, paid issuance and
checkout guards `9dd9c61`, returns/financial actions `323b2de`, staff queues
`6c0fc92`. This records code completion, not deployment or live database validation.

## Delivered behavior

- On-site rentals only for CHECKED_IN overnight/day-tour stays. No public
  advance holds or standalone walk-in rentals. Full staff-attested received
  payment and current expected rate are required before transactional issuance.
- Owner-configurable same-day hours default to 06:00–17:00 Asia/Manila.
  PER_INTERVAL supports positive whole-minute rates such as PHP 50/3 minutes;
  prepaid whole blocks determine time and price. Legacy PER_HOUR remains 60
  minutes. PER_DAY/PER_USE purchases end at the saved same-day cutoff.
- Rental-only charges/payments remain separate from booking money. Purchased
  prices, durations and operating windows are saved as snapshots. Individual
  assets have unique current ownership; quantity pools account for rented stock.
  Inventory edits cannot invalidate outstanding ownership or usable capacity.
- Full physical returns record staff/time and assessments for every assigned
  asset, or damaged pool quantity. Only owned inventory is released. Damage makes
  stock unavailable; a type with no usable stock becomes inactive. Returns can
  occur after closing, but no automatic return or inventory release occurs.
- Staff assess positive extra charges with reasons and settle the exact full
  remaining balance. Payment voids retain reason, actor and time, restoring debt
  without refunding money or deleting purchased time/charges.
- Timed extensions fully prepay whole blocks from current dueAt strictly before
  expiry, checking expected due/rate, ownership, settlement and the intersection
  of saved/current same-day hours. Daily/per-use rentals cannot extend.
- Unreturned equipment and rental debt independently block stay checkout.
  New financial actions require a checked-in stay; identical recorded retries
  remain safe after departure. Reservation/type/asset locks, request identities
  and transactional audits protect accounting and checkout coordination.
- Paginated active, overdue and returned queues filter before count/pagination
  within one repeatable-read snapshot. At paid dueAt an ISSUED rental is overdue;
  returned history retains financial debt. Stay/type, reference/name search and
  inclusive saved Manila service-date filters are available.

## API and integration

All routes use `/api/v1/equipment-rentals`:

| Route | Permission |
| --- | --- |
| GET / and GET /:id | rentals:read |
| GET /availability/:equipmentTypeId | rentals:read |
| POST / | rentals:issue and rentals:payments |
| POST /:id/return | rentals:return |
| POST /:id/charges | rentals:charges |
| POST /:id/payments | rentals:payments |
| POST /:id/payments/:paymentId/void | rentals:void-payment |
| POST /:id/extensions | rentals:issue and rentals:payments |

Availability is advisory and creates no hold. Action bodies use request keys;
server timestamps and verified accounting cannot be supplied by clients.
Money returns as decimal strings. See the
[frontend transition guide](../plans/equipment-rental-frontend-transition.md)
and [approved plan](../plans/16-on-site-equipment-rentals.md).

## Verification and rollout limits

Final implementation verification passed lint, formatting, build, 48 unit suites
(380 tests) and 23 E2E suites (132 tests). Schema-bearing increments passed Prisma
validation and migration/schema comparison. Persistence and concurrency are mocked.

Three rental migrations remain unapplied:

- `20260913000000_rental_hours_and_interval_pricing`
- `20260913001000_equipment_rental_foundation`
- `20260913002000_rental_operation_retries`

No seeds, deployment or production changes were run. Verify real PostgreSQL
constraints, rollback, competing issuance, return/extension, inventory edits,
retries and checkout coordination in a designated nonproduction database before
rollout. Coordinate prerequisite stay/payment migrations and frontend contracts.

## Deferred

Live database verification and deployment; partial returns; standalone rentals;
lost-item/write-off handling; charge voids/refunds; automatic late/damage fees;
gateway/proof-review rental payments; notifications and automatic collection.

## Development verification — 2026-09-13

The owner identified the configured environment database as development. All nine
pending payment-first, stay and rental migrations were applied using migrate
deploy; subsequent status reports all 27 migrations up to date. This supersedes
the unapplied status recorded at implementation completion above.

Rollback-only live probes verified 12 validated rental constraints, all six
rental permissions, rental request-key uniqueness, invalid quantity/cutoff/return
metadata rejection, positive charge/payment enforcement, one initial charge,
void metadata, and advisory lock exclusion/release across two database sessions.
Temporary rental, charge and payment records were rolled back. No demo seed or
deployment ran. These probes do not verify full concurrent service operations;
competing issuance, return/extension, inventory edits and checkout races remain
required before rollout. Production rollout is not authorized by development work.

## Live service verification Part 1 — approved: 6ee2033

The opt-in `npm run verify:rental-concurrency` builds current code, then replays
committed migrations in a uniquely named synthetic schema on the development
DIRECT_URL. Enum additions commit before dependent statements. Real Prisma,
audit, settings and rental services use that schema; checks ensure raw SQL and
foreign keys are isolated from existing development records. Synthetic fixtures
and a fixed application clock allow deterministic operating-hour checks. The
verifier removes only its own schema in cleanup; it does not run the demo seed.

Live tests passed competing quantity and individual issuance (one paid rental,
one 409 capacity conflict), concurrent identical issuance retries (one rental/
audit), return versus timed extension (consistent full return and settlement),
and recorded return retries (one return audit and preserved attendance). This
exposed an individual issuance bug that mocked persistence missed: nested asset
assignment creation supplied equipmentTypeId, which Prisma already derives from
the parent's composite relation. Removing the redundant field fixes issuance.

Lint/build, 380 unit tests and 22 rental route E2E tests pass. This increment is
approved and committed. Live inventory-edit and stay-checkout races follow
in Part 2; these tests do not establish all possible race orderings.

## Live service verification Part 2 — approved

The same verifier now invokes the real EquipmentService, ReservationStaysService
and supporting reservation management/expiration/confirmation services. Synthetic
checkout fixtures include complete occupants and settled booking payments.

Additional races cover quantity stock edits and individual asset maintenance
versus issuance; new issuance versus checkout; full return versus checkout;
extra charges versus checkout; rental settlement versus checkout; and payment
voids versus checkout. Assertions ensure issued stock remains usable, checked-out
stays cannot own equipment or gain rental debt, rental settlement does not change
booking payments, and retried checkout produces one audit. These runs accept either
valid serialized winner and do not claim exhaustive scheduling coverage.

No new module, migration, route or production feature is added in this increment.
All 12 live scenarios passed (five Part 1, seven Part 2), together with build,
lint and script formatting. The synthetic schema was removed. Existing
development records were untouched; no deployment or demo seed ran. This final
rental verifier increment is approved. No additional
implementation defect was found by the Part 2 run.
