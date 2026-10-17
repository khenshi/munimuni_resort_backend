# Rental Equipment Catalog Simplification

**Updated:** 2026-10-17 (Asia/Manila)
**Status:** Parts 1–3 (rental-only pricing) are implemented and verified in the
worktree; their development database migration is applied. Part 4 (category
removal) is implemented and verified; its migration and the authorized
development reset/reseed are complete. Backend application
deployment and the separate Admin frontend change remain pending.

## Objective

Make the equipment catalog exclusively represent items offered for rental.
Use **Rental Equipment** in staff-facing labels and documentation, remove the
stored `isRentable` toggle, and require a valid rental rate on every equipment
type. Staff use the existing active/inactive status to enable or disable a type.
Remove equipment categories so the catalog consists directly of rental types
and their quantity stock or individually tracked assets.

This plan changes the catalog and its rental eligibility checks. It preserves
the established prepaid issuance, return, extension, payment, and stay-checkout
workflows.

## Current implementation

- Parts 1–3 removed the stored `isRentable` toggle and made `rentalPrice` and
  `pricingMode` required. New types start `INACTIVE`; deactivation is blocked
  while equipment remains issued.
- Part 4 removes the category model/relation, endpoints, DTOs, service methods,
  audit catalog constants, examples and fixture creation. Activation and rental
  eligibility now use type status directly.
- Shared `equipment:read`, `equipment:create`, and `equipment:update`
  permissions remain on type and asset management endpoints.
- Inventory supports `QUANTITY` and `INDIVIDUAL` tracking. Individually tracked
  assets have condition and availability states; quantity-tracked types use
  stock totals and unavailable quantities.
- The updated seed contains only priced rental types. The previously unpriced
  retired fixture was removed during the explicitly authorized migration recovery.

## Terminology and boundaries

- Use **Rental Equipment** for the catalog, **Rental Equipment Types** for
  product profiles, and **Rental Equipment Assets** for individually tracked
  physical items. There is no category-management screen or category filter.
- Keep **Rentals** for issued rental transactions, returns, and extensions.
- Retain existing type/asset/rental model names, modules, route paths, shared
  permissions, audit event identifiers, and media ownership paths. Remove the
  category resource rather than renaming it. A wholesale rename is outside
  this change.
- Keep operational supplies and internal equipment outside this catalog.
  Existing housekeeping inventory remains a separate domain.

## Schema and rate rules

1. Remove `EquipmentType.isRentable` and the `is_rentable` database column.
2. Make `rentalPrice` and `pricingMode` non-nullable for every type, including
   inactive types. The price must be greater than zero and remains a decimal
   string in API requests/responses.
3. Preserve `PER_USE`, `PER_HOUR`, `PER_DAY`, and `PER_INTERVAL` pricing.
4. Require `rentalIntervalMinutes` between 1 and 1440 for `PER_INTERVAL` only;
   store null for other pricing modes. Preserve the existing effective
   60-minute interval for `PER_HOUR` in rental rate responses.
5. Replace the database rental-policy check that references `is_rentable` with
   positive-price and valid-interval constraints. Preserve stock, tracking,
   asset condition, assignment, and occupancy constraints.
6. Add a new migration; do not edit applied migration history. Regenerate the
   Prisma client after the schema change.

There is no legacy API alias or automatic conversion of non-rental equipment
into priced rental equipment. Existing rows with missing rates must be dealt
with explicitly before enforcing the new schema; never invent a price or use
a zero-price fallback. The development database is disposable, so rollout may
use a guarded reset/reseed. The user has explicitly authorized that reset for
the category-removal implementation, scoped to the confirmed development target.

## API and service behavior

### Catalog creation and updates

- Remove `isRentable` from create/update DTOs, response schemas, selections,
  audit snapshots produced by new writes, examples, and frontend contracts.
- Reject the removed request field explicitly so stale clients cannot appear
  to disable rentals successfully. Do not broadly tighten unrelated DTOs.
- Require `rentalPrice` and `pricingMode` when creating a type. On PATCH, omitted
  pricing fields retain their values; explicit null is invalid.
- Validate the merged pricing policy on PATCH. Moving away from interval
  pricing clears interval minutes; moving to interval pricing requires valid
  minutes. Reject contradictory submitted minutes.
- Continue creating types as `INACTIVE`, with the existing stock initialization.
  After Part 4, activation requires available stock and the existing type
  validation, with no category prerequisite.
- Remove toggle-specific price-clearing branches and obsolete helpers/tests.
  Preserve the outstanding-rental guard when setting status to `INACTIVE`.
- Inactivity must retain configured rates; changing the catalog must not rewrite
  existing rental rate snapshots, charges, or payments.

### Rental availability, issuance, and extensions

- Remove checks of the deleted `isRentable` field. Eligibility still depends on
  active type status after Part 4; issuance additionally checks operating hours,
  stock, asset condition/occupancy, checked-in reservation, and exact payment.
- Keep the availability response's calculated `rentable` boolean. It is a
  read-only eligibility result derived from active type status after Part 4, not a
  stored catalog toggle. Keep `withinOperatingHours` and `availableQuantity`
  separate; document that `rentable: true` does not guarantee immediate stock
  or an open rental window.
- Preserve the existing availability response behavior for inactive catalog
  entries, including zero available quantity and a null rate.
- Preserve expected-rate conflict detection, transaction/advisory locks,
  idempotency, prepaid issuance, timed extension restrictions, returns, and
  financial clearance. Existing rentals remain returnable and payable.
- Remove category deactivation and its guards in Part 4. Preserve type
  deactivation and asset/stock guards.

## Admin frontend handoff

The frontend integration changes are required alongside the backend contract:

- Rename staff catalog labels to Rental Equipment and remove the rentable toggle.
- Always show and require rental price and pricing mode in type creation forms.
- Show interval minutes only for interval pricing. Preserve tracking, stock,
  image, capacity, condition, and asset-management controls.
- Stop sending or parsing `isRentable`; treat returned catalog price and pricing
  mode as required. Retain handling of the calculated availability `rentable`
  field, inactive types, operating hours, and unavailable stock.
- Remove category forms, selectors, filters, labels, response parsing, and
  category API calls. Type creation and editing no longer submit `categoryId`.
- Use the existing status action to disable rentals and surface conflicts when
  outstanding issued equipment prevents deactivation.

Backend implementation will update the canonical frontend guide and add a
focused guide at `docs/frontend-integrations/rental-equipment.md`, linked from
the documentation index. That guide must state the changed request/response
fields, existing routes/permissions, validation errors, and deployment order.
Actual changes in the separate Admin repository are a separate implementation
task; this backend plan provides its contract and checklist.

The canonical guide was absent at implementation start. A concise guide index
has been added alongside the focused rental-equipment handoff.

## Implementation parts

### Part 1 — Schema and fixtures

- Update Prisma nullability and remove the toggle; create the constraint migration.
- Update foundation/demo/reset fixtures and test-account documentation where
  affected. Remove the internal/non-rental fixture without adding fake rates.
- Confirm fresh migration application and seeding produce only valid rental types.

### Part 2 — Catalog contract and rental checks

- Update catalog DTOs, services, examples, OpenAPI wording, and audit snapshots.
- Remove toggle branches from availability, issuance, and extension logic.
- Retain active-status, inventory, payment, and concurrency protections.
- Update unit and HTTP E2E fixtures to the required-rate contract.

### Part 3 — Documentation, review, and verification

- Publish the Admin handoff and update the canonical guide/index.
- Search runtime code, current API docs, and active seed scripts for obsolete
  `isRentable` usage; historical migrations/archives may retain historical text.
- Run Prisma validation/generation, lint, build, full unit tests, and relevant
  equipment/image/rental HTTP E2E tests.
- Apply all migrations and seed against a disposable local test database;
  verify database rejection of null/nonpositive prices and invalid intervals.
- Obtain a deep review of changes affecting rental payments and concurrency.
- Record the results and any deployment blockers here. Archive the completed
  plan after the implementation and required checks finish.

### Part 4 — Remove equipment categories (implemented)

#### Schema and migration

- Add a new migration after `20261017000000_rental_only_equipment`; do not edit
  or reapply the already applied rental-only migration.
- The user explicitly authorizes removal of previous development data and a
  deployed development reset/reseed. No old category-state conversion,
  compatibility fields, or category backfill is required.
- Remove `EquipmentCategory`, the type's `category` relation and `categoryId`
  field/column, its foreign key, and the category/status index. Add a type-status
  index if needed to support the existing status-filtered catalog query.
- Drop the category table and its dependent category metadata in a new
  migration; retain previous migration history. Regenerate Prisma and verify
  fresh schema application. The authorized guarded development reset may
  replace previous records with current test fixtures.

#### API, services, and authorization

- Remove all `/equipment-categories` operations, their controller, DTOs,
  service methods, examples, Swagger tags, and category-only tests. No aliases
  or compatibility endpoints are introduced.
- Remove `categoryId` from type create/update/list inputs and remove `category`
  from type responses and new audit snapshots. Reject supplied `categoryId`
  explicitly in those inputs rather than silently accepting stale clients.
- Remove category lookups, joins, row locks, active-category checks, and
  category-deactivation branches from catalog, rental availability, issuance,
  and timed extension paths. Retain type/reservation/asset locks and all other
  stock, expected-rate, payment, idempotency, and checkout protections.
- Keep the calculated availability `rentable` field, now derived from type
  status. Operating hours and available quantity remain separate response fields.
- Retain the shared `equipment:*` permissions and role grants used by type and
  asset endpoints. Do not remove them as part of deleting category routes.
- Existing rentals under disabled types remain returnable and financially
  correctable under their existing lifecycle rules.

#### Fixtures, frontend handoff, and verification

- Remove category creation from demo/reset/concurrency fixtures and category
  relations from mocks. Keep priced active/inactive types with both tracking
  modes. Remove obsolete category helpers and imports.
- Update the focused Rental Equipment guide, canonical guide index, examples,
  and Swagger contracts. The separate Admin frontend must remove category
  management, filters and selectors and update request/response parsers.
- Add contract coverage for rejected `categoryId`, category-free type responses,
  and absent category routes/OpenAPI paths, while proving shared permissions
  still protect type and asset operations.
- Verify absence of category tables/columns and valid required rental rates
  after migration and the authorized development reset/reseed.
- Run Prisma generation/validation, lint, build, full unit tests, relevant HTTP
  E2E tests, and isolated inventory/payment concurrency verification. Obtain a
  deep review of the removed rental eligibility gates and lock dependencies.
- Record Part 4 results separately from the completed Parts 1–3 evidence below.
  Coordinate the breaking category-field removal with backend/Admin rollout.

## Acceptance criteria

- Every equipment type represents rental equipment and has a positive price and
  pricing mode, including inactive types.
- No current catalog request, response, or database column exposes `isRentable`.
  Requests containing the removed field fail validation.
- Staff-facing wording uses Rental Equipment. Category routes, schema and fields
  are removed; other resource names/routes, shared permissions and audit history
  retain their identities. Supplied `categoryId` fails validation.
- Both inventory tracking modes and all four pricing modes continue to work.
- Type status and physical availability determine rental eligibility;
  deactivation cannot bypass outstanding-rental protections.
- Category-free active and inactive fixture types have valid rates and use type
  status directly for eligibility.
- Issuance and extensions remain prepaid, rate-validated, and idempotent under
  concurrency. Returns, rental settlement, and stay-checkout gates still work.
- Rental operations preserve their immutable snapshots and append-style money
  history. The explicitly authorized development reset replaces previous test
  records and is not a runtime financial correction flow.
- Seeds, Prisma constraints, DTOs, OpenAPI examples, tests, and frontend guidance
  agree on the new contract.

## Out of scope

Seasonal pricing, booking extras, public checkout, staff advance booking,
Cloudinary upload optimization, new rental pricing modes, free rentals,
general asset management, and wholesale route/model/permission renaming.

## Implementation and verification record

### Parts 1–3 completion record

- Removed the stored toggle, required catalog rates, and added migration
  `20261017000000_rental_only_equipment`. The existing database interval check
  remains; new NOT NULL and positive-price constraints enforce rental pricing.
- Removed toggle-specific branches, updated staff-facing Swagger wording,
  preserved status/category checks, and retained the calculated availability
  response field.
- Updated seeds, shared Swagger examples, DTO/service/HTTP tests, and the rental
  concurrency verifier. Replaced the unpriced retired fixture with a deliberately
  priced inactive Double Kayak fixture.
- Added the Admin handoff and canonical guide index. No Admin repository changes
  are included.
- Prisma generation, build, lint, and all 765 unit tests across 76 suites pass.
  Equipment, equipment-image, rental, and unit-deactivation HTTP E2E tests pass
  (61 tests across four suites).
- Independent deep review found no financial, idempotency, or inventory blockers.
- The isolated rental verifier passes all 13 constraint/concurrency scenarios.
  Its stale housekeeping constructor and completed-stay correction expectation
  were aligned with current services and existing unit-test contracts; runtime
  checkout/correction behavior was not changed. Its synthetic schema was removed.
- All 53 migrations and demo seeding passed in a temporary isolated schema on
  the approved development Neon database. All three demo rental types have
  valid rates, including the inactive type. The schema was removed afterward.
  This used the existing Neon adapter; it does not constitute local PostgreSQL
  seed verification or change deployed public tables.
- The user's first migration attempts failed because one of five existing
  development equipment types was an unpriced Retired Paddle Board. The
  transaction left the old schema intact. After explicit approval, recovery
  deleted only that inactive fixture, guarded against assets, rentals, or images,
  marked the failed attempt rolled back, and reapplied the migration.
- Final development verification reports all 53 migrations applied. The stored
  toggle is absent; price and pricing mode are NOT NULL, positive-price and
  interval constraints remain, and all four remaining types have valid rates.
  During that recovery no full reset or reseed was performed, no rates were
  invented, and financial records and audit history were retained. The later
  authorized Part 4 reset is recorded below.

### Part 4 completion record

- Removed category schema/controller/DTO/service/audit-catalog definitions,
  category joins and rental gates, seed fixtures, shared examples and obsolete
  tests. Type status directly determines calculated rental eligibility.
- Added `20261017010000_remove_equipment_categories`. Create/PATCH/list reject
  `categoryId`; type responses and OpenAPI omit the category resource. Shared
  equipment permissions, inventory locks and payment protections remain.
- Updated the focused Admin handoff. Actual Admin frontend code remains a
  separate task and must remove category forms, filters and response parsing.
- Prisma validation/generation, build, lint, all 765 unit tests (76 suites),
  63 related HTTP E2E tests (four suites), and all 13 isolated database constraint/
  concurrency scenarios pass. Independent deep review found no blockers.
- Applied all 54 migrations to the confirmed development Neon target, then ran
  the explicitly authorized guarded development reset/reseed. Previous test
  accounts, sessions, bookings and financial fixtures were replaced. All table/
  status coverage checks passed and 22 gallery links were preserved.
- Post-reset read-only checks confirm no category table, no `category_id` or
  `is_rentable` columns, five correctly priced equipment types, zero missing
  rental-payment ledger links, and zero leftover verification schemas.
- Deploy the updated backend application to match the database schema. Source,
  migrations, tests and documentation have passed the recorded verification;
  application deployment remains pending.
