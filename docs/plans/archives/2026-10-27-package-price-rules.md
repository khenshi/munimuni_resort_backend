# Current Plan

## Package price rules: periods and recurring weekdays

**Date:** 2026-10-26 (Asia/Manila)

**Status:** Implemented and locally verified; archived 2026-10-27.

## Objective

Replace package-level weekday/weekend fields with package-specific price rules
while keeping one regular/base price on every package.

The completed feature supports:

- a regular/base fallback price;
- a price for a bounded date period;
- a recurring weekday price, such as every Sunday;
- permanent recurring rules with no end date;
- package-compatible units: per package, per night, or per guest;
- one authoritative resolver used by every booking entry point;
- immutable resolved pricing evidence for holds, requests, reservations, and
  booking revisions.

This milestone excludes promotions, coupons, holiday calendars, global
cross-package rules, demand pricing, arrival-time extra-guest charging, and
payment-gateway automation.

## Confirmed product rules

### Package and unit compatibility

Each package has one compatible pricing unit derived from its existing type and
pricing mode:

| Package configuration | Price unit | Meaning of regular/base price |
| --- | --- | --- |
| Day tour + per person | PER_GUEST | Price for each booked guest |
| Day tour + fixed | PER_PACKAGE | Price for the package's included guests |
| Overnight + fixed | PER_NIGHT | Price for each charged night |

Rules using another unit are rejected. A package update that would make an
active rule incompatible is also rejected.

Fixed day-tour guests above includedGuests continue to use the one active Basic
Day Tour's resolved PER_GUEST rate for the same service date. Exactly one active
Basic Day Tour remains required when an extra-guest charge applies.

### Rule kinds and date semantics

Two rule kinds are supported:

- DATE_RANGE requires startDate and endDate and applies to every charged date in
  the half-open interval [startDate, endDate).
- WEEKDAY requires one weekday and may have optional effective startDate and
  endDate. A null start is unbounded in the past, and a null end remains
  effective until deactivated.

API weekday values are SUNDAY through SATURDAY. Persistence maps these to
0 through 6, where 0 is Sunday. Charged dates remain PostgreSQL DATE values
represented at UTC midnight, consistent with current code. Operating-time
checks remain in Asia/Manila.

A permanent recurring rule is a WEEKDAY rule with no end date. It works for
every package through the package's compatible unit:

- Overnight Every Sunday applies its PER_NIGHT amount to each Sunday night.
- Fixed day-tour Every Sunday applies its PER_PACKAGE amount when the service
  date is Sunday.
- Basic Day Tour Every Sunday applies its PER_GUEST amount to each booked guest.

Each rule belongs to one package. Applying the same rule to multiple packages
requires creating one rule per package.

### Resolution precedence

For each charged date and compatible unit:

1. Use the matching active DATE_RANGE rule.
2. Otherwise use the matching active WEEKDAY rule.
3. Otherwise use Package.basePrice as the regular price.

A rule replaces the regular price for that date and unit; it is not added to
the base price. Inactive rules never participate.

At most one active rule may match at each precedence level. Active date ranges
for the same package/unit may not overlap. Active effective ranges for the same
package/unit/weekday may not overlap. Adjacent half-open ranges are valid.
A date-range rule may overlap a weekday rule because precedence is explicit.
No manual priority field is needed.

For overnight stays, resolve every night in [startDate, endDate); checkout is
not charged. The implementation must not perform one query per night.

### Rule lifecycle

Rules are never hard-deleted. Staff deactivate them with a required reason, and
the audit log retains the before/after values and reason. Reactivation is
allowed through update, but compatibility and overlap checks run again.
Repeating an update that leaves the same state is idempotent and creates no
duplicate mutation.

## Persistence design

### Package changes

- Keep Package.basePrice, make it required for every package, and store it as
  Decimal(12,2).
- Remove Package.weekdayPricePerGuest and Package.weekendPricePerGuest from
  Prisma, PostgreSQL, DTOs, examples, and responses.
- Keep Package.pricingMode. Package type plus pricing mode derives the unit.
- Add Package.priceRules.

### New enums and model

Add these enums:

    PackagePriceUnit       PER_PACKAGE | PER_NIGHT | PER_GUEST
    PackagePriceRuleKind   DATE_RANGE | WEEKDAY
    PackagePriceRuleStatus ACTIVE | INACTIVE

Add PackagePriceRule:

    id          UUID primary key
    packageId   UUID foreign key to Package; cascade on package deletion
    name        VARCHAR(150), required
    unit        PackagePriceUnit
    amount      DECIMAL(12,2)
    kind        PackagePriceRuleKind
    startDate   DATE, nullable only as described for WEEKDAY
    endDate     DATE, nullable only as described for WEEKDAY
    dayOfWeek   SMALLINT, nullable for DATE_RANGE
    status      PackagePriceRuleStatus, default ACTIVE
    createdAt   TIMESTAMPTZ
    updatedAt   TIMESTAMPTZ

Database checks enforce:

- amount is greater than zero;
- dayOfWeek is null or from 0 through 6;
- DATE_RANGE has both dates, no weekday, and startDate before endDate;
- WEEKDAY has a weekday and, when both dates exist, startDate before endDate.

Use the existing btree_gist extension for partial exclusion constraints:

- active DATE_RANGE rules exclude overlapping daterange values for the same
  package and unit;
- active WEEKDAY rules exclude overlapping bounded or unbounded effective
  ranges for the same package, unit, and weekday.

Inactive rules may overlap. Reactivating one may return 409 Conflict. Add lookup
indexes covering package, status, kind, unit, dates, and weekday. PostgreSQL is
the final concurrency authority.

### Reservation pricing evidence

Add pricingBreakdown JSONB to Reservation. New reservations store the validated
version-4 breakdown while retaining existing scalar price columns for
compatibility, payment summaries, and reporting.

Each breakdown entry contains:

    {
      "date": "2026-08-04",
      "sourcePackageId": "uuid",
      "sourcePackageName": "Family Overnight",
      "ruleId": "uuid-or-null",
      "ruleKind": "BASE",
      "rateName": "Regular price",
      "unit": "PER_NIGHT",
      "unitPrice": "5000.00",
      "quantity": 1,
      "subtotal": "5000.00"
    }

ruleKind is BASE, DATE_RANGE, or WEEKDAY. Base entries have ruleId null.
Fixed day-tour extra-guest entries identify Basic Day Tour as the source.

Quantities are:

- PER_PACKAGE: 1;
- PER_NIGHT: 1 per breakdown date;
- PER_GUEST: booked guest count, or only a fixed package's extra-guest count.

Breakdown subtotals must equal packageSubtotal plus entranceSubtotal. Booking
extras remain in their existing separate breakdown.

## Migration and reset safety

This milestone intentionally does not provide a production data backfill. The
user approved resetting only the disposable development/testing database.

The migration must fail explicitly if any package rows exist before it:

1. Check packages and raise a descriptive PostgreSQL exception when nonempty.
2. Add enums, rule table, checks, indexes, exclusion constraints, relations, and
   the reservation breakdown column.
3. Drop the legacy weekday/weekend columns.
4. Make packages.base_price non-null.

This guard prevents accidental deployment over existing package data. Do not
run prisma/reset-testing.ts, prisma migrate reset, or equivalent commands until
the exact database URL has been verified as non-production.

After migration, update reset/testing fixtures:

- Basic Day Tour basePrice becomes the old weekday value, currently 250.00.
- Do not seed weekday/weekend rules; the operator will add them through the API.
- Other packages retain their existing base prices.
- Update every fixture, mock, and example containing legacy fields.

If preserving real package rows becomes necessary, stop and create a separate
reviewed backfill migration instead of removing the guard.

## Staff API contract

Use existing package permissions and nested routes:

    GET   /api/v1/packages/:id/price-rules
    POST  /api/v1/packages/:id/price-rules
    PATCH /api/v1/packages/:id/price-rules/:ruleId

- GET requires packages:read and lists active and inactive rules in a stable
  order.
- POST and PATCH require packages:update.
- There is no hard-delete route. Remove sends PATCH with status INACTIVE and a
  reason.
- Reactivation sends PATCH with status ACTIVE.

Inputs enforce:

- required trimmed name, 1 through 150 characters;
- positive decimal-string amount with at most two decimals;
- package-compatible unit;
- API weekday enum mapping;
- required and forbidden fields for each kind;
- valid half-open dates;
- deactivation reason, trimmed and 1 through 1000 characters;
- at least one PATCH field;
- validation of the fully merged record, not only supplied PATCH fields.

Responses use:

- 400 for malformed input or incompatible package/unit shape;
- 404 when the package or nested rule does not exist;
- 409 for overlap, reactivation conflict, or a concurrent conflict.

Amounts are returned as two-decimal strings. Rule responses expose status and
timestamps but no internal provider data.

Mutations invalidate the packages cache only after commit. Record:

- PACKAGE_PRICE_RULE_CREATED;
- PACKAGE_PRICE_RULE_UPDATED;
- PACKAGE_PRICE_RULE_DEACTIVATED;
- PACKAGE_PRICE_RULE_REACTIVATED.

Audit details contain safe before/after values and the deactivation reason.

Public and staff package catalog responses expose only the regular/base price.
Date-dependent prices are returned by authoritative quotes, not calculated by
the frontend.

## Application architecture

Keep catalog ownership in src/packages:

- PackagePriceRulesController owns HTTP and permissions.
- PackagePriceRulesService owns CRUD, merged validation, audit, cache, and
  conflict translation.
- PackageRateResolver owns read-only matching and breakdown construction.

Export PackageRateResolver from PackagesModule and import PackagesModule into
ReservationsModule. Packages does not import reservations, preserving one-way
dependencies and avoiding a circular module import.

The resolver accepts the caller's Prisma transaction/client so booking work
remains in existing transactions. It loads all matching rules once and resolves
dates in memory. Controllers remain thin. Database constraints remain
authoritative for races.

## Authoritative booking behavior

Replace the existing weekday/weekend lookup in ReservationsService with the
shared resolver.

Apply it consistently to:

- public quotes;
- checkout/payment-request preparation;
- staff checkout holds and staff booking flows;
- walk-in creation;
- payment-request review and reservation conversion;
- booking-change previews and approved amendments.

Holds and payment requests save the version-4 snapshot. Submission, review, and
conversion use that snapshot and do not resolve current catalog rules again.
Reservation creation copies the breakdown to Reservation.pricingBreakdown.
Staff and public reservation responses expose the saved breakdown.

### Amendment pricing

Preserve historical pricing while handling changes:

- Until approval, the existing reservation is untouched.
- For the same package and charged date, reuse the saved breakdown's unit price
  and source after catalog changes; recalculate only quantity.
- Newly added charged dates resolve current active rules.
- Removed charged dates leave the proposal.
- Changing packages resolves all proposed dates using the new package's rules.
- Fixed-package extra guests on an unchanged service date reuse the saved Basic
  Day Tour unit price. A new service date resolves the current Basic rate.

Approval saves a new version-4 breakdown, while revision history retains the
prior state. Any increased balance continues to block check-in until paid.

## Snapshot and response contract

Extend bookingPaymentSnapshotSchema to version 4:

- versions 1 through 3 remain parseable without a breakdown;
- version 4 requires a nonempty validated breakdown;
- all newly created pricing snapshots use version 4;
- aggregate scalar fields remain unchanged;
- public quote and reservation DTOs include the breakdown.

Update Swagger and the frontend integration guide with:

- regular/base catalog semantics;
- rule routes and permissions;
- half-open DATE_RANGE behavior;
- permanent and bounded WEEKDAY rules;
- date-range precedence;
- mixed-rate overnight stays;
- fixed-package extra-guest source pricing;
- decimal strings and version-4 breakdowns;
- the requirement to trust quote totals.

## Implementation milestones

### Milestone 1 — Schema and generated client

1. Add Prisma enums, PackagePriceRule, package relation, required base price,
   and reservation breakdown.
2. Add guarded SQL migration, checks, indexes, and exclusion constraints.
3. Regenerate Prisma client.
4. Add focused schema checks without resetting a database.

Progress: Prisma validation and client generation pass. The application build
fails because package and reservation services still select removed legacy
fields and allow a null base price. This planned cross-milestone dependency must
be resolved in milestones 2–3 before the build gate can pass. The SQL has not
been exercised against a database.

Exit: Prisma validation and generated build types succeed; SQL safety and
constraints are reviewed.

### Milestone 2 — Package contracts and rule management

1. Remove legacy fields from package DTOs, selects, mappings, examples, and
   tests; require basePrice for Basic Day Tours.
2. Add rule DTOs, controller, service, Swagger examples, audit, cache handling,
   and conflict translation.
3. Enforce active-rule compatibility when package configuration changes.
4. Test CRUD, merged PATCH validation, status transitions, overlap,
   authorization, cache, and audit behavior.

Progress: Nested rule routes, merged validation, audit, cache invalidation, package
compatibility locking, and package base-price contracts are implemented. Focused
unit tests pass. HTTP authorization, database exclusions/concurrency, and full
contract verification remain open; the application build still depends on the
reservation pricing changes in milestone 3.

Exit: staff can manage rules safely.

### Milestone 3 — Shared resolver and pricing breakdown

1. Implement deterministic resolution and bulk rule loading.
2. Add version-4 snapshot and breakdown schemas.
3. Refactor Basic, fixed plus extra guest, and overnight pricing.
4. Persist and expose breakdowns while preserving scalar totals.
5. Test resolver behavior, totals, and absence of per-night query loops.

Progress: Bulk rule resolution, version-4 validation, quotes, snapshot pricing,
reservation storage, and reservation responses are wired. Application build
passes and focused tests cover precedence and saved rates. Booking workflow,
legacy snapshot amendment behavior, examples, and full integration tests remain
open; milestone 3 is not yet verified complete.

Exit: authoritative quotes produce correct version-4 totals and explanations.

### Milestone 4 — End-to-end booking workflows

1. Update holds, requests, approval/conversion, staff holds, walk-ins, unified
   booking views, and booking amendments.
2. Confirm saved snapshots survive later rule edits.
3. Confirm reservation conversion copies the held breakdown exactly.
4. Update mocks, fixtures, notification examples, and version 1–3 compatibility.

Progress: Holds and requests retain their snapshots; conversion copies the saved
breakdown, amendments retain unchanged nightly rates, and reservation updates
retain version-4 evidence. Focused tests cover conversion, saved and new dates,
legacy snapshot parsing, and hold/review services. Development fixture prices
were updated without running a reset. Full workflow and HTTP verification remain
open. The walk-in fixture test exits with code 139 under the local Node 20,
which is outside the supported Node 22–24 range.

Exit: all booking paths produce or consume identical saved pricing.

### Milestone 5 — Reset, documentation, and full verification

1. Verify the target database is disposable development/testing data.
2. Run the approved reset and migration only against that verified database.
3. Set Basic Day Tour base price to 250.00 without recurring seed rules.
4. Update frontend documentation, Swagger, fixture notes, and implementation
   record.
5. Run full verification.
6. Archive the completed plan/record and update the plan index.

Exit: schema, runtime, tests, API documentation, frontend handoff, and
development data agree.

## Verification matrix

### Rule validation and concurrency

- valid compatible rule for each package configuration;
- incompatible units rejected;
- malformed kind/date/weekday combinations rejected;
- permanent, start-bounded, end-bounded, and fully bounded weekday rules;
- same-specificity overlaps rejected under concurrent writes;
- adjacent ranges accepted;
- cross-kind overlap accepted with date-range precedence;
- deactivation removes a rule from resolution;
- conflicting reactivation rejected;
- incompatible package configuration changes rejected.

### Pricing

- regular fallback;
- Basic Day Tour per-guest period and recurring rates;
- fixed day-tour package override plus Basic extra-guest rate;
- overnight fallback;
- overnight permanent weekday rates;
- overnight stays crossing fallback, weekday, and period rates;
- checkout date excluded;
- decimal arithmetic and aggregate/breakdown equality;
- no per-night query loop.

### Workflow consistency

- quote, hold, request, approval, reservation, staff booking, and walk-in totals
  match;
- later rule edits do not alter held or reserved totals;
- amendments reuse unchanged dates and resolve new dates;
- increased amendment balance blocks check-in until paid;
- old snapshots remain readable;
- cache invalidation and audit records are correct.

### Commands

Run proportionately by milestone and fully at completion:

    npx prisma validate
    npx prisma generate
    npm run lint
    npm test
    npm run build
    npm run test:e2e
    git diff --check

Run migration, exclusion, and concurrency checks only against the explicitly
verified disposable database.

## Risks and controls

- **Accidental data loss:** guarded migration and database identity verification.
- **Ambiguous prices:** compatibility checks, precedence, and exclusions.
- **Historical repricing:** version-4 snapshots and reservation breakdowns.
- **Workflow drift:** one exported resolver inside existing transactions.
- **Frontend miscalculation:** regular catalog price plus authoritative quote.
- **Performance:** bulk loading and in-memory nightly resolution.
- **Module cycles:** one-way ReservationsModule to PackagesModule dependency.

## Definition of done

- Package rows and API contracts contain only the regular/base price.
- Legacy weekday/weekend columns and fields are removed.
- Staff can manage period and permanent/bounded weekday rules.
- Conflicting active rules are rejected transactionally.
- All booking paths share one resolver and produce consistent totals.
- Holds and reservations retain immutable pricing evidence.
- Snapshot versions 1 through 3 remain readable.
- Approved development reset succeeds without recurring seed rules.
- Tests, lint, build, E2E, migration checks, Swagger, frontend documentation,
  and active-plan state are synchronized.

## Stop condition

Stop after this package price-rule milestone is implemented, verified, and
archived. Do not add arrival-time extra-guest charging, promotions, coupons,
holiday calendars, global rules, demand pricing, or payment automation.

## Implementation and verification record

- Implemented package base prices, guarded migration, staff price-rule management,
  shared bulk resolver, version-4 pricing evidence, reservation persistence,
  quote and booking integration, and frontend/Swagger handoff.
- Prisma validation and generation, lint, build, and OpenAPI generation passed.
- Node 22 container: 87 unit suites (952 tests) and HTTP E2E suite (286 tests)
  passed; additional focused tests cover fixed-package extra guests, compatibility,
  and final validation changes. HTTP suites use their existing mocked providers.
- The isolated loopback PostgreSQL test database applied all 57 migrations. The
  populated-package guard rejected the migration, adjacent ranges and cross-kind
  overlap were accepted, and invalid and overlapping rules were rejected. Two
  concurrent weekday inserts produced one exclusion conflict. A rolled-back real
  resolver test verified fallback, weekday, period precedence and decimal totals.
- The guarded reset command succeeded against that disposable database with the
  PostgreSQL provider. Basic Day Tour was 250.00 and no price rules were seeded.
- These checks do not establish deployed behavior or a live end-to-end booking
  with payment/media providers. The migration intentionally rejects databases
  with package rows; preserving them requires a separately reviewed backfill.

## Neon development recovery

On 2026-10-27 the user authorized resetting the Neon development database after
this migration failed on existing packages. Inspection showed five package rows,
23 reservations, an unresolved failed migration, and no new price-rule table or
reservation breakdown column. Package data and dependent records were cleared,
the failed attempt was marked rolled back, and the migration was applied. The
guarded reset then succeeded using Node 22 and the PostgreSQL adapter over the
direct connection. It reported 12 restored gallery links; package gallery rows
were already removed by the package cascade and were recreated from fixtures.
Post-reset verification found five packages, 11 reservations, Basic Day Tour at
250.00, no price rules, no unresolved failed migrations, and an up-to-date Prisma
schema. Deployed application behavior was not checked.
