# Active plans

## Reservation availability request limits

- Availability checks allow 300 requests per minute; reservation quotes allow
  120 requests per minute. Other route limits remain unchanged.
- Both operations allow 10 seconds to acquire a transaction and 20 seconds
  to execute, accommodating slower database responses during date selection.
- Customer frontend request timeout remains 45 seconds. Live reproduction of
  the reported errors is still needed to confirm whether throttling was the cause.

## Staff-recorded booking-change payments

**Status:** Implemented on 2026-11-19.

- Staff with `payments:create` can record a payment directly from an
  `AWAITING_PAYMENT` amendment in the Booking Changes detail modal.
- The endpoint accepts the existing payment methods and account/reference
  rules, and accepts either the saved required amount or full amount.
- Payment creation and amendment finalization run in one transaction with
  idempotency, audit, notification, payment-window, and booking-version checks.
- No database schema or migration change was required.

## Editable room-material issuance at check-in

**Status:** Implemented on 2026-11-18.

- Check-in readiness now returns room-standard LINEN materials, current room
  stock, and currently available stockroom quantities.
- Staff submit an editable quantity for every room material during check-in;
  zero is valid when the stockroom cannot provide the item.
- The backend issues only the submitted quantity, which cannot exceed either
  the room shortage or available stock. Room standards are not changed.
- Missing check-in materials create no separate shortage record for now; the
  existing checkout inspection continues to account for the stock physically
  present in the room.
- No database schema or migration change was required.

## Early overnight checkout release and non-blocking housekeeping

**Status:** Implemented on 2026-11-19.

- Checking out an overnight reservation releases its active room assignments
  for future booking immediately by setting `blocksAvailability` to false;
  assignment rows and housekeeping task links remain for history.
- Day-tour capacity remains consumed for the day that was used.
- Open housekeeping tasks now produce a `HOUSEKEEPING_PENDING` check-in warning
  instead of a blocker. Guests may check in while the task remains pending or
  in progress, and housekeeping staff may continue the task after check-in.
- Editable room-material issuance is still required during check-in.
- No database schema or migration change was required.

## Guest booking request tracking

Cancelled bookings can obtain a fresh email OTP to read guest request and
refund history. The history endpoint accepts that session for read access.

## Configurable voucher redemption limits

**Status:** Implemented on 2026-11-18.

- Voucher definitions now require a positive `maxRedemptions` value or `null`
  for unlimited use.
- Successful redemptions and active checkout holds consume capacity; released
  holds return capacity, while cancellations and refunds do not restore a
  consumed use.
- The staff voucher API and form expose the limit and consumed-use count.
- The migration preserves existing single-use behavior before the authorized
  development resets; the reset fixtures include both limited and unlimited
  examples.
- On 2026-11-18, the Docker and configured Neon development databases were
  migrated, reset, and reseeded with the limited and unlimited voucher fixtures.

## Required staff profile contacts

**Status:** Implemented on 2026-11-18.

- Staff profile create and update inputs require email, phone, emergency contact
  name, and emergency contact phone.
- The Prisma model and migration enforce non-null values for all four fields.
- Privacy-scoped responses may omit the private contact fields for viewers who
  are not authorized to see them.
- The migration refuses to invent contact data for existing null rows; local
  operators must backfill real values or reset development fixtures first.
- On 2026-11-18, the Docker and configured Neon development databases were
  migrated, reset, and reseeded; all seeded staff profiles have complete
  required contact details.

## Reservation occupant birth dates and derived category

**Status:** Implemented on 2026-11-18.

- Reservation occupant inputs now require `dateOfBirth`.
- The persisted `category` column and `ReservationOccupantCategory` enum were
  removed.
- API responses retain a read-only `ADULT`/`MINOR` label derived from the
  occupant birth date and reservation `startDate`.
- Staff and public guest-list editors no longer submit or edit category.
- The migration refuses to invent dates for existing null birth dates; local
  operators must backfill real dates or reset development fixtures before
  applying it.

## Presentation-ready demo seed

**Status:** Implemented in the guarded testing reset on 2026-11-15. Focused
seed tests, formatting/lint/build checks, and a disposable PostgreSQL reset with
`DEMO_BASE_DATE=2026-12-01` passed.

### Delivered

- Added strict `DEMO_BASE_DATE=YYYY-MM-DD` parsing with Manila-date defaulting;
  preview and completed reset reports display the selected date.
- Anchored presentation fixtures and historical timestamps to that date while
  keeping active holds relative to the actual reset time.
- Populated every application table, including price rules, booking-date blocks,
  and room-material inspections.
- Enforced two records per value for typed status fields and documented string
  lifecycle fields, plus global coverage for valid non-status enum values.
- Added readable fixtures for catalog, reservation, payment, hold, rental,
  housekeeping, notification, HRIS, and booking-change lifecycle coverage.
- Notification fixtures are visible in both the Front Desk and Superadmin demo
  inboxes; staff-assignment notifications remain staff-scoped at runtime.

The reset remains destructive and development/test-only; the normal foundation
`prisma:seed` workflow and application APIs are unchanged.

## Schema integrity and normalization

**Status:** Implemented on 2026-11-16. The schema migration, fresh disposable
database, Docker reset, and explicitly acknowledged Neon reset all completed
successfully.

### Delivered

- Replaced the redundant equipment-rental payment table with canonical
  `payments` rows, enforcing reservation-versus-rental ownership and payment
  purpose at the database boundary.
- Normalized booking-extra package applicability into
  `booking_extra_package_types` while preserving the existing API array shape.
- Restored missing history and ownership foreign keys, added payment
  additional-charge ownership enforcement, corrected package guest-count
  checks, and enforced booking-date-block lifecycle metadata consistency.

The shared `User` and `StaffProfile` identity fields remain intentionally
separate: staff records can exist before login accounts and personnel history
must not depend on authentication identity fields. The shared media table and
other low-value cleanup items remain out of scope.

## Booking date blocks for booking availability

**Status:** Implemented in backend and admin frontend on 2026-11-14. The
focused backend tests, isolated migration/reset verification, and frontend
typecheck/lint/webpack build pass. The full admin Vitest run still has unrelated
baseline failures in existing modules.

### Objective

Allow `ADMIN` and `SUPERADMIN` users to block a date range so new day-tour and
overnight bookings cannot be quoted, held, created, or amended into the blocked
period. The backend remains authoritative for the block and all availability
decisions.

### Recommended product rules

- A block is global across all booking packages and accommodation types. A
  package-specific or unit-specific closure is out of scope for this feature.
- Store dates as a half-open interval, `[startDate, endDate)`, using date-only
  values in the resort's configured timezone. The admin UI should present the
  end date as an inclusive “blocked through” date and normalize it before the
  API request.
- A day-tour booking is blocked when its service date is inside the interval.
- An overnight booking is blocked when any occupied night overlaps the interval;
  a checkout on the first blocked date is therefore allowed because that date is
  not an occupied night.
- Blocks affect new bookings, checkout holds, staff walk-ins, payment requests,
  and booking-date amendments. Existing confirmed reservations are not changed
  or automatically cancelled.
- Pending holds are rechecked when they are completed or approved. Creating a
  block does not automatically cancel or refund an existing hold; completion
  fails with the normal availability conflict and the hold can expire normally.
- Allow an optional reason when creating a block. Deactivation has no separate
  reason field or required reason input. Do not hard-delete blocks; retain
  inactive records for auditability.
- Allow adjacent ranges, reject overlapping active ranges, and reject an empty
  or reversed range. Initially allow only today and future dates and cap one
  request to a bounded range (recommended maximum: 365 days).

### Backend API and authorization

- Add a dedicated permission such as `reservations:block-dates` and grant it to
  `ADMIN` and `SUPERADMIN` in the identity definitions and seed/reset data.
  Other staff roles must receive `403`; do not reuse the broad settings update
  permission as the authorization boundary.
- Add a booking-date-blocks module/service with protected endpoints:
  - `GET /booking-date-blocks` with optional date-range and status filters;
  - `POST /booking-date-blocks` to create an active block;
  - `POST /booking-date-blocks/:id/deactivate` to mark a block inactive.
- Return normalized dates, status, reason, creator/deactivator display data,
  and timestamps. Keep all overlap, date policy, and authorization validation
  server-side.
- Add `BOOKING_DATE_BLOCKED` to the availability-reason contract. Public
  availability and quote responses must identify the blocked date range without
  exposing internal implementation details.
- Apply the block check inside the shared reservation availability calculation
  and in the shared `preparePaymentRequest` path. This must cover public quotes,
  public payment holds, staff holds, walk-ins, payment-review approval, and
  booking-change previews; a saved availability snapshot must not bypass a
  newly-created block.
- Keep cancellation, check-in, checkout, and other operations that do not move
  booking dates unaffected. Do not duplicate block checks in controllers or in
  the frontend.
- Use the same transaction/concurrency boundary as availability checks. Serialize
  create/deactivate operations with booking availability evaluation (for example,
  a dedicated advisory-lock key) so a block cannot be created concurrently with
  a final hold without one operation observing the other.

### Database and migration

Add a dedicated table, for example `booking_date_blocks`:

| Column                                     | Purpose                         |
| ------------------------------------------ | ------------------------------- |
| `id`                                       | UUID primary key                |
| `start_date`                               | Inclusive first blocked date    |
| `end_date`                                 | Exclusive boundary date         |
| `reason`                                   | Optional operator explanation   |
| `status`                                   | `ACTIVE` or `INACTIVE`          |
| `created_by_user_id`, `created_at`         | Creation audit fields           |
| `deactivated_by_user_id`, `deactivated_at` | Optional lifecycle audit fields |
| `updated_at`                               | Record update timestamp         |

- Add Prisma relations to the user/staff identity model, a check constraint for
  `end_date > start_date`, and indexes supporting active-range queries by
  status/start/end date.
- Enforce active-range overlap in the service transaction while holding the
  booking-date-block lock. Adjacent ranges are valid; overlapping active ranges
  return a conflict response.
- Add one forward migration for the new table and permission catalog/role seed
  changes. No existing reservation, package, or inventory rows need conversion.
- Keep reset/seed data free of active blocks so local environments are not
  unexpectedly unavailable. Seed the permission assignment and, if needed, a
  deterministic inactive fixture for tests only.
- Because compatibility is not required for this planned change, remove any
  unused temporary schema/API artifacts before implementation is finalized. A
  reset followed by the migration must produce the same schema as a fresh
  install. The rollback path is dropping the new table and permission seed
  changes before the feature is adopted; do not alter historical reservations.

### Audit and operational visibility

- Record create and deactivate actions in the existing audit system with the
  actor's readable name, exact normalized date range, optional creation reason,
  previous status, and resulting status.
- Ensure audit detail rendering uses the block reason and user names rather than
  raw foreign-key IDs where display metadata is available.
- Return request IDs and structured conflict/validation errors consistently with
  the existing API error contract.

### Admin frontend

- Add a permission-gated “Booking date blocks” section, preferably as its own
  route under the existing settings/operations navigation while keeping the
  backend module independent of the singleton resort settings table.
- Show active and inactive blocks with blocked-through dates, reason, creator,
  status, and created/deactivated timestamps. Add range/status filters and clear
  loading, empty, unavailable, forbidden, validation, overlap, and conflict
  states.
- Add a create-block form with start date, end date, and optional reason. Show
  the inclusive date label used by staff and explain that all booking packages
  are affected.
- Add a deactivate confirmation without a reason field. Do not offer hard
  delete.
- Update availability, quote, hold, and booking-change UI handling so
  `BOOKING_DATE_BLOCKED` is shown as a readable booking-unavailable message and
  not as a generic capacity error. The frontend must not calculate availability
  or payable totals.
- Add route integration status and project-state documentation once the feature
  is implemented, not during this planning-only change.

### Verification plan

- Unit/service tests cover date normalization, past-date and maximum-range
  validation, optional reason handling, adjacent ranges, overlap rejection,
  inactive range reuse, and concurrent create-versus-hold behavior.
- Availability tests cover day tours, overnight occupied-night boundaries,
  blocked dates, unblocked dates, and the new reason code.
- Integration tests cover public quotes, public holds, staff holds, walk-ins,
  payment approval, and amendment previews, including a block created after a
  pending hold.
- Regression tests prove confirmed reservations can still be viewed, cancelled,
  checked in, and checked out, and that blocks do not alter inventory or room
  readiness by themselves.
- Authorization tests prove `ADMIN` and `SUPERADMIN` can list/create/deactivate,
  while unauthorized staff receive `403`; audit entries are emitted for each
  mutation.
- Run the backend focused test suite, Prisma migration/reset verification, and
  the admin frontend format, typecheck, lint, and build checks before handoff.

### Non-goals

- Package-specific, accommodation-unit-specific, hourly, recurring, or seasonal
  closures.
- Automatic cancellation, refund, reassignment, or notification for existing
  reservations when a block is created.
- Replacing existing room/accommodation inventory availability rules.

### Implemented decisions

1. Blocks are global across all packages and accommodation types.
2. The admin uses an inclusive blocked-through date; the backend stores and
   evaluates an exclusive `endDate` boundary.
3. Overnight stays checking out on the first blocked date remain allowed because
   that date is not an occupied night.
4. Existing confirmed bookings remain valid. Pending holds are rechecked at
   completion or approval and are not automatically cancelled or refunded.
5. New blocks start today or later and cover at most 365 days.
6. The creation reason is optional, and deactivation has no separate reason
   field or input.
7. A new block cannot overlap an existing active reservation (`CONFIRMED` or
   `CHECKED_IN`), an unexpired active checkout hold, or an unexpired
   payment-gated booking-change inventory hold. Checked-out and cancelled
   reservations, plus expired holds, do not prevent a block. The API returns a
   structured `BOOKING_DATE_BLOCK_BOOKING_CONFLICT` response with readable
   booking references, package names, statuses, dates, guest counts, and hold
   expiry times for the admin to display.

# Archived plans

## Archived: Package guest pricing and additional-guest charges

**Status:** Archived; implemented in backend and admin frontend with disposable
migration and focused verification pass on 2026-11-14.

### Objective

Make guest pricing explicit for both package types while keeping the backend
quote and saved pricing snapshot authoritative across public bookings, staff
holds, walk-ins, payment review, reservations, and amendments.

### Product rules

| Package configuration | Base price                    | Included guests                                    | Additional guests                                                                                                                          | Capacity                          |
| --------------------- | ----------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| Day tour + per guest  | Per guest, one service date   | Not used                                           | No separate surcharge; every guest uses the package rate                                                                                   | Existing shared day-tour capacity |
| Day tour + fixed      | Per package, one service date | Required; zero allowed and free of charge          | `guestCount - includedGuests`; use the package override when set, otherwise the active Basic Day Tour per-guest rate for that service date | Existing shared day-tour capacity |
| Overnight             | Per night                     | Required; zero allowed and free of entrance charge | `guestCount - includedGuests`; use the package's configured additional-guest rate                                                          | `guestCount <= maxGuests`         |

- Fixed day-tour packages retain their current “good for” behavior. The
  additional-guest rate is an optional package override; when blank, the quote
  resolves the active Basic Day Tour `PER_GUEST` rate for the service date.
- Overnight packages retain fixed per-night base pricing, but add an included
  guest count and a configured additional-guest rate. Included guests do not
  create a surcharge.
- Included guest counts are non-negative, so zero is valid. With zero included
  guests, every booked guest is treated as an additional guest.
- `maxGuests` remains a hard capacity limit, not a pricing field. A quote,
  hold, walk-in, payment request, or amendment above it is rejected.
- Overnight additional-guest pricing is charged per guest per night, matching
  the overnight package's per-night unit.

### Confirmed implementation decisions

1. Overnight additional-guest pricing is per guest per night.
2. The overnight additional-guest rate is required whenever
   `maxGuests > includedGuests`; it is not required when included guests equal
   capacity.
3. Package-specific additional-guest prices are regular scalar rates. Seasonal
   rules continue to apply only to package base rates and Basic Day Tour
   fallback rates.

### Backend and database changes

- Add nullable `additional_guest_price` as `Decimal(12,2)` to `Package`.
- Extend package DTOs, Prisma selects, responses, Swagger examples, audit
  snapshots, seed/reset fixtures, and frontend package types.
- Validate combinations centrally in package configuration:
  - per-guest day tours cannot set included guests or an additional-guest rate;
  - fixed day tours require a non-negative included-guest count and allow a
    nullable positive override;
  - overnight packages require a non-negative included-guest count, require
    `includedGuests <= maxGuests`, and require a positive surcharge when there
    is additional capacity.
- Keep `PackagePriceRule` compatibility unchanged: overnight base rules remain
  `PER_NIGHT`, fixed day-tour base rules remain `PER_PACKAGE`, and Basic Day
  Tour fallback rules remain `PER_GUEST`.
- Refactor the shared reservation pricing calculation so every entry point
  computes the same additional-guest quantity and subtotal. Do not duplicate
  pricing in controllers or the admin frontend.
- Extend pricing breakdown evidence to identify package, entrance, and
  additional-guest lines. Overnight surcharge lines must be represented per
  charged night when the recommended per-night decision is accepted.
- Add the new package pricing fields and surcharge totals/counts to quote,
  hold, payment-request, reservation, booking-change preview, and payment
  review contracts. Existing scalar totals remain decimal strings.
- Version the booking-payment snapshot for the new semantics (next snapshot
  version after the current version 5), while continuing to parse historical
  snapshots without additional-guest fields. New holds and reservations must
  save the resolved surcharge rate/source and breakdown so later catalog edits
  cannot change an existing balance.

### Frontend changes

- Package create/edit modal:
  - day tour + per guest: show only per-guest base pricing;
  - day tour + fixed: show included guests, allowing zero, and optional
    additional-guest price override with “blank uses Basic Day Tour rate”
    guidance;
  - overnight: show base price per night, included guests, additional-guest
    price, and maximum guests;
  - show the capacity relationship and block invalid values before submission.
- Package details/listing should label overnight prices as “per night” and show
  included guests, additional-guest rate, and maximum guests distinctly.
- Quote and payment/review screens should render server-provided package,
  included-guest, additional-guest, per-night, subtotal, and total lines. The
  frontend must not calculate payable amounts.
- Booking amendment and reservation detail views should display the saved
  surcharge evidence and distinguish an old saved rate from the current
  package configuration.
- Update response validators, fixtures, focused UI tests, frontend integration
  documentation, and QA scenarios.

### Migration and reset strategy

- Forward Prisma migration `20261114100000_package_guest_pricing` adds
  `packages.additional_guest_price`, reservation pricing evidence columns, and
  a positive-value check constraint for package overrides.
- Preserve existing package data: current fixed day-tour behavior maps to a
  null override and continues using Basic Day Tour; current overnight packages
  need an explicit included-guest value and surcharge policy before activation.
- If the configured database is the approved disposable development database,
  update reset/seed fixtures directly and run migration plus seed. Do not reset
  or mutate an operational database as part of this plan.
- No compatibility adapter or client-side fallback may invent a surcharge when
  the backend does not provide one. Existing historical snapshots remain
  authoritative.

### Verification matrix

- Package validation covers every type/mode combination, zero/non-negative
  included guests, null/positive rates, included guests equal to capacity,
  included guests below capacity, and all over-capacity rejections.
- Pricing tests cover fixed day-tour base-only, fixed day-tour extra guests
  using the Basic Day Tour fallback, fixed day-tour override, per-guest day
  tour, overnight base-only, overnight included guests, overnight surcharge,
  and the exact maximum-capacity boundary.
- Multi-night tests cover the recommended per-night surcharge and differing
  Basic Day Tour/base seasonal rates without per-night query loops.
- Workflow tests cover public quotes, customer payment holds, staff holds,
  walk-ins, payment-request approval, reservation creation, booking changes,
  saved snapshot reuse, and balance/check-in gates.
- Contract tests cover DTOs, Swagger examples, frontend validators, pricing
  breakdowns, audit before/after details, and decimal-safe totals.
- Run Prisma format/generation, focused backend tests, backend build/lint,
  frontend typecheck/lint/focused tests/build, migration verification against
  the disposable database, and `git diff --check`.

### Explicit non-goals

- No age categories, child pricing, room-specific guest tiers, gateway
  automation, automatic refunds, or retroactive repricing.
- No seasonal additional-guest override rules in this milestone unless the
  owner selects that as a separate requirement.
- No frontend-side total calculation or duplicate availability authority.

### Stop condition

Stop when package configuration, every booking/payment entry point, saved
pricing evidence, admin presentation, migration/reset fixtures, and focused
tests agree on the confirmed surcharge cadence and capacity rules. Do not add
new pricing modes or extra pricing abstractions beyond those acceptance cases.

## Archived: checkout room-material accountability

**Status:** Implemented in code; migration and full verification are the
remaining handoff checks.

### Locked workflow

- Room-type standards are the only room-material configuration. Physical-unit
  additions, housekeeping task-start room inspection, room targets, and task
  room-inspection history are removed.
- Materials have a `WORK_SUPPLY` or `LINEN` purpose. Only LINEN materials from
  room standards are issued to the assigned room at check-in.
- Checkout readiness exposes current room stock and required standard quantity.
  Checkout accepts usable, damaged, and missing quantities only, and blocks
  reservation completion until every required line is accounted for.
- Usable linen transfers to LAUNDRY automatically; damaged linen creates an
  explicit `DISPOSE` movement; missing linen creates an explicit
  `ADJUSTMENT_OUT` movement. Nothing is silently discarded.
- Checkout commits the inspection and reservation state in one transaction and
  creates no housekeeping task in that transaction. A separate post-commit
  action creates one idempotent CHECKOUT housekeeping task per released room.
- Housekeeping task start issues only the saved task materials and accepts no
  room-inspection payload. Post-checkout task snapshots use task templates and
  room standards; physical-unit additions are not read.
- Cancelling a task settles its issued materials and never creates replacement
  work. Cancelling the last open task makes the room ready by the derived room
  status; another open task still keeps the room not ready.

### Database and contract changes

Migration `20261112100000_checkout_room_material_accountability` adds material
purpose, reservation-linked inventory movements, reservation room inspection
and line tables, and a unique checkout-task identity. It removes the obsolete
room-target, task-inspection, and physical-unit-addition tables. Development
reset is supported; compatibility adapters are intentionally not provided.

The admin contract now includes checkout room inspection lines in stay
readiness and checkout, while task detail/start responses expose saved task
materials and room requirements without target or inspection sections.

### Verification

Run Prisma formatting/generation, backend build, focused backend tests, and the
frontend typecheck, focused tests, format check, lint, and production build.

## Payment method and account handling

**Status:** Implemented in the backend on 2026-11-08. Staff advance bookings,
walk-ins, reservation payments, equipment rental payments, and refunds now use
the shared cash/non-cash reference rules. Bank-transfer and e-wallet payments
capture an active matching account snapshot; refunds persist the resort payout
account snapshot. Prisma migration, DTOs, Swagger, frontend guidance, and
focused regression tests were updated. Lint, formatting, production
type-check, and focused route E2E verification pass. The full unit run has two
unrelated Windows symlink-permission failures in the existing local-media
provider tests, and the Nest build is blocked by its existing Windows
`dist/hris` cleanup error.

## Archived: Unified Housekeeping and Room Inventory

**Location inventory replacement (2026-11-10):** The active stock model is now
`HousekeepingMaterialBalance`, unique by material and physical location. Movement
history remains immutable, while housekeeping task accountability is stored in
`HousekeepingTaskMaterialAllocation` and split dispositions reference allocation
IDs. The former `HousekeepingMaterialHolding` table and holding foreign keys are
removed by migration `20261109000000_location_inventory`; no legacy data adapter
or backfill is provided because the approved development reset cleared the old
schema. The admin frontend uses the matching location-balance and allocation
contract. The development fixtures and isolated verifier now pass.

**Status:** Location-based inventory replacement is complete; catalog,
room-standard, stacking, and completion-settlement foundations are implemented.
**Implementation:**
Milestones 1–2 and the task-level snapshot slice of milestone 3 are implemented
in the backend. This includes task-type wiring, stacked checkout creation,
one-in-progress room enforcement, creation-time material snapshots, pending
snapshot replacement, shortage-safe snapshot-based issue on start, and the
frontend integration guide. It now also includes read-only start/completion
previews, a unified room-inventory read model, saved room-target deltas,
cancellation settlement, replacement-task creation, and administrator readiness
verification. Persisted confirmed-usable inspection and operation replay are
implemented. Backend processing holdings, administrator requirement amendments,
and automatic room-target reconciliation are now implemented. Frontend
rendered workflow proof and deployment verification remain pending by scope.
This consolidated plan replaces the earlier overlapping drafts.

### Confirmed snapshot policy

Room-standard and physical-room-addition materials are included for
`POST_CHECKOUT`, `ROUTINE_CLEANING`, and `DEEP_CLEANING`. `GENERAL` excludes
room contents and uses only its task-type work-supply template. This behavior
is stored as a task-type configuration flag so future task types are not
hard-coded. Task-type work-supply materials remain included through their
existing templates.

### Goal and scope

One task workspace supports room inspection, supplies, room replenishment,
exceptions, completion, and inventory history. Existing material movements and
holdings remain the stock authority. Admin configuration defines expected
contents; templates and task snapshots are not stock balances.

Deliver the backend contracts and frontend handoff in this repository. Building
the room board, room-type tables, and task dialogs belongs to the admin frontend
workspace and is a separate implementation milestone.

### Final decisions

- Task types are database records, initially seeded with POST_CHECKOUT,
  ROUTINE_CLEANING, DEEP_CLEANING, and GENERAL. Preserve source CHECKOUT/MANUAL.
  Codes are immutable; names are editable. Protect POST_CHECKOUT from retirement.
- Units are database records, initially seeded with PIECE, SET, PAIR, BOTTLE,
  BOX, PACK, BAG, ROLL, LITER, and KILOGRAM. Admins can add custom units.
- ADMIN/SUPERADMIN alone configure catalogs, room standards, and defaults.
  Operational readers may list active types/units; existing action permissions
  and staff/department scope still apply to execution.
- Multiple pending tasks may stack per physical room; only one IN_PROGRESS
  task per room. Every open task blocks check-in.
- Checkout creates a separate task per occupied room, regardless of other
  tasks or stock shortages. No stock reservation or deduction at creation.
- Task creation snapshots the applicable task-type supplies, room standards,
  and physical-room additions into task-level material requirements. Later
  template or configuration changes do not rewrite existing tasks.
- Pending task requirements may be replaced through a task-scoped materials
  endpoint. The replacement does not change the task-type or room templates.
- Starting issues all required stock atomically. A shortage keeps the task
  pending until receipt of stock or an audited admin requirement amendment.
- Completion includes a disposition review: consume, return, keep in room,
  transfer, or authorized disposal. Laundry returns may follow completion.
- Cancellation accounts for issued stock and creates replacement blocking work,
  unless an admin explicitly verifies room readiness with a reason.
- No automatic unit conversion, partial initial issue, silent substitutions,
  recurring scheduler, purchasing, payroll, valuation, or guest damage billing.

### Room-type standard inventory

Add a Standard Room Inventory table to each accommodation type. Example:

| Material   | Standard quantity | Canonical unit |
| ---------- | ----------------- | -------------- |
| Pillow     | 4                 | PIECE          |
| Blanket    | 2                 | PIECE          |
| Bath towel | 4                 | PIECE          |

Physical rooms inherit these standards. An admin may add room-specific quantities;
effective target = type standard + room addition, grouped by material.
For this milestone additions cannot subtract or override the type standard.
If a room needs a lower standard, correct its type or defer an explicit override
feature. Removing an unused configuration line is allowed and audited; this
does not delete the material, movement history, or prior task snapshots.

Persist type standards separately from physical room holdings. Return expected,
recorded, and confirmed-usable quantities separately. Quantity alone does not
establish cleanliness. Do not treat amenities/catalog labels as tracked stock
or automatically create stock when a standard is configured.

Cleaning supplies belong to task-type work-supply templates, with additions
scoped by room and task type. Example: 0.25 L detergent is a task supply;
four pillows is a room target. Reject the same material being counted as both
purposes in one task configuration to prevent duplicate issuance.

A standard edit applies to future task snapshots. Display current-standard
differences for rooms, but perform no automatic stock movement or check-in block
solely because an admin changed the standard. Existing tasks use their saved
version; explicit pending-task refresh requires admin confirmation and audit.
Changing a physical room's accommodation type must preserve holdings, display
the target difference, and use the existing booking-safe type-change rules.

### Canonical data and constraints

Add the following model responsibilities to prisma/schema.prisma. Names below
are implementation targets, not additional feature modules:

| Model                                | Responsibility and uniqueness                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| HousekeepingMaterialUnit             | ID, immutable unique code, optional symbol, active status, timestamps                                |
| HousekeepingTaskType                 | ID, immutable unique code, name, status, default priority                                            |
| AccommodationTypeMaterialStandard    | Type/material unique pair; positive target quantity                                                  |
| AccommodationUnitMaterialAddition    | Room/material unique pair; positive additional quantity                                              |
| HousekeepingTaskTypeMaterial         | Task type/material unique pair; work-supply quantity                                                 |
| HousekeepingUnitTaskMaterialAddition | Room/task type/material unique triple; additional work supplies                                      |
| HousekeepingTaskMaterialRequirement  | Task/material unique pair; snapshotted quantity used by task start                                   |
| HousekeepingTaskRoomMaterialTarget   | Task/material unique pair; snapshotted room target used for delta issue                              |
| HousekeepingTaskRoomInspection       | Task/material unique pair; committed usable, missing, and damaged room count                         |
| HousekeepingTaskDisposition          | Completion operation, source holding, quantity, disposition, and movement reference where applicable |
| HousekeepingTaskOperation            | Persisted operation identity, intent fingerprint, actor, and replay record for task mutations        |

Add task type, version, and legacy handling fields to HousekeepingTask. Snapshot
task type name/code and default priority when created. Snapshot room targets and
work supplies together, using one consistent configuration version.
Persist one `HousekeepingTaskMaterialRequirement` row per task/material with
three-decimal quantity. Do not store source metadata on the row. Existing
pending tasks may be backfilled once; completed and already-started tasks must
not be changed.
Store room inspection decisions with the task start transaction; an
uncommitted preview is advisory, never an inventory write. Every room target
must be accounted for as usable, missing, or damaged before start. Missing and
damaged counts are inspection facts and do not silently create disposal or
adjustment movements.

Replace the one-open-task-per-room index with a partial unique index for
IN_PROGRESS. Add checkout uniqueness for CHECKOUT/reservation/room, preserving
manual task stacking. Detect legacy duplicate checkout identities before adding
the constraint; report conflicts rather than deleting history.

Reuse existing material/holding/movement tables. KEEP_IN_ROOM is a disposition
record and leaves the holding/in-use balance unchanged. Original issue lineage
survives transfer and subsequent tasks; current movement records the task
performing the action.

Use decimals with the existing three-decimal precision and database maximum.
Reject duplicate lines and merged quantity overflow. Material unit is inherited
by requirements, never selected independently. Freeze a material unit after
movement history, configuration references, or any task requirement snapshot.
Retired units/materials remain readable and eligible for authorized settlement
of existing holdings; reject new issues/selections.

### End-to-end workflow

#### 1. Configure and establish room contents

Admins create units/materials, define room-type standards, room additions, and
task-type work supplies. Seed catalogs idempotently without overwriting edited
names, active state, or admin-created rows.

Existing room contents must be physically counted during onboarding. Link known
holdings; use authorized opening stock and issue operations for previously
unrecorded stock with explicit provenance. Never seed actual operational room
contents from expected quantities or double-count existing warehouse balances.

#### 2. Checkout or manual task creation

Checkout snapshots requirements per currently occupied room in its existing
transaction. Keep existing tasks separate. Manual task creation chooses an
active type, with GENERAL as the compatible default for old callers.

No inventory is reserved. Show advisory shortages and configuration blockers.
Missing/retired template materials must be visible in the task; never silently
omit a requirement. Prevent invalid edits in configuration routes. Handle
recoverable legacy configuration defects as a blocked task while retaining
checkout atomicity; real database/integrity failures still roll back checkout.

When creating a manual or checkout task, load the selected task type, the
applicable accommodation-type standards, and physical-room additions; merge
quantities by material; and save the resulting snapshot in the same
transaction as the task. Optional task-specific additional materials are
saved into the same snapshot rather than issued immediately. A room addition
is additive and must not repeat the room-type standard quantity.

Require a stable request key for the new manual creation contract; retain old
callers through the coordinated rollout window. Checkout uses its database
identity for semantic duplicate prevention.

#### 3. Inspect and start

Claim/assignment retains current staff eligibility rules. Start preview shows
saved targets, recorded holdings, staff-confirmed usable quantities, dirty
reusables, missing/damaged items, and generated issue quantities.

For room targets, issue max(0, saved target - confirmed usable room holdings).
For work supplies, issue the saved requirement. Never count laundry/repair as
available or usable. Never turn an untracked physical count into stock silently.
Excess usable room stock may remain and is shown; no automatic disposal/return.

Task start reads only the saved task-level requirements. It does not
recalculate task-type templates, room standards, or room additions. It checks
all materials first and returns every shortage together; a shortage creates no
movement, holding, balance change, or partial issue.

The start command confirms the preview, checks permissions, locks the
room/task/materials/holdings, then records inspection rows, issues, start
timestamp, and audit atomically. A shortage commits none of these writes and
reports exact deficits. Previously completed physical movements may be
recorded separately from the task screen even while pending; future previews
must use that updated holding state.

A task with no required issue starts without an empty movement. Repeated starts
return the committed result. A legacy in-progress task is not retroactively
issued supplies. Reassignment never triggers another issue.

#### 4. Work and exceptions

The same screen offers extra issue, unused return, consume, laundry/repair
transfer, and damage/missing reporting. All derive the room from the task and
validate source ownership. A report alone never writes off stock: disposal
requires existing adjust permission; staff without it request admin resolution.

An active task may inspect holdings issued by older completed tasks in the same
room, retaining their original lineage. Block new task issues after completion
or cancellation. Processing settlement remains allowed after task completion.
Room-level inventory mutations share the room lock even when called through
existing generic inventory routes.

#### 5. Complete and review

Present outstanding task supplies and the latest inspected room contents.
Suggest quantities but require user confirmation:

- CONSUME: consumables actually used;
- RETURN_TO_STOCK: physically returned usable/unused items;
- KEEP_IN_ROOM: usable items left installed or stocked;
- TRANSFER: reusable items physically sent to laundry/repair;
- DISPOSE: loss/damage with reason and permission.

Every issued quantity must be accounted for by prior movements or this review.
A KEEP_IN_ROOM decision is not a new holding and cannot be reused to settle
another task's supplies. Completion reconciles any remaining room-target
deficit from central stock; a pending admin amendment is the explicit
mechanism for an approved requirement exception before start. Started-task
supply history remains immutable; any readiness exception is a separate
audited admin decision, never an implicit override.

A single idempotent completion command revalidates the preview and commits all
movements, dispositions, task completion, and audit. A stale preview or invalid
quantity produces a conflict with no partial write. Processing transfers count
as accounted for even though their holdings remain in use outside the room.

#### 6. Processing, readiness, and cancellation

Processing queue lists outstanding laundry/repair holdings with room/task
history. Clean/repaired physical returns use RETURN_TO_STOCK. Transfer,
cancellation, and guest checkout never create stock or increase on-hand
quantity; completion may issue existing central stock to restore a saved room
target, and that issue is rolled back if stock is insufficient.

Check-in remains blocked while any PENDING/IN_PROGRESS task exists. Completion
of one stacked task does not clear the others. Preserve existing occupancy,
maintenance, settlement, assignment, and timing gates.

Cancellation atomically settles the task's issued inventory and either creates
a replacement blocking task or records an explicit admin readiness verification.
Replacement work must inspect current holdings instead of copying initial
issues. If another task remains in progress, replacement stays pending.
Cancelling one task never cancels the remaining stack.

### API contract and service ownership

All paths below are relative to /api/v1; finalize request examples alongside DTOs.

| Surface                    | Planned contract                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Units                      | GET/POST housekeeping/material-units; PATCH housekeeping/material-units/:id                                        |
| Task types and supplies    | GET/POST housekeeping/task-types; PATCH housekeeping/task-types/:id; GET/PUT housekeeping/task-types/:id/materials |
| Type standards             | GET/PUT accommodation-types/:id/material-standards                                                                 |
| Physical room additions    | GET/PUT accommodation-units/:id/material-additions                                                                 |
| Room/task supply additions | GET/PUT accommodation-units/:id/task-material-additions                                                            |
| Room contents              | GET housekeeping/rooms/:id/inventory                                                                               |
| Task creation              | Existing POST housekeeping/tasks extended with type and operation key                                              |
| Task material snapshot     | Task responses include `materials`; PUT housekeeping/tasks/:id/materials replaces pending requirements             |
| Task previews              | POST housekeeping/tasks/:id/start-preview and completion-preview                                                   |
| Task execution             | Existing start/complete/cancel routes extended with versioned intent and operation key                             |
| Requirement amendment      | PATCH housekeeping/tasks/:id/requirements; admin, reason, pending-only                                             |
| Extra movements            | Existing material movement routes plus task-screen orchestration; same writer and validations                      |
| Processing                 | GET housekeeping/material-holdings with location, material, room, task, and pagination filters                     |

PUT configuration routes replace the relevant collection with an expected
version to prevent lost admin edits. No catalog delete routes. Active-only
lists serve staff; admins may include inactive records. Config writes require
both explicit permission and ADMIN/SUPERADMIN authority.

Expose the material unit relation (`unit.id`, `unit.code`, and `unit.symbol`)
in material and movement responses. Materials must submit
`unitId`; do not expose a free-form unit string. Add task type, requirement
snapshots, shortages, and versions via Zod schemas and Swagger examples. Do
not expose fingerprints or private audit internals.

HousekeepingModule imports HousekeepingInventoryModule for one transactional
movement writer accepting the caller's transaction. Inventory resolves task
references through Prisma and does not import HousekeepingModule.
Accommodation routes may use an exported inventory configuration service;
keep stock/configuration ownership in the inventory feature.

Lock order must be documented and uniform across existing and new writers:
existing global identity/staff locks where applicable, rooms in sorted order,
tasks in sorted order, materials in sorted order, then holdings in sorted order.
Audit and operation records use the same transaction. Serialize operation
identity through database uniqueness and replay validation; changed intent
with the same key conflicts. Stacking and check-in share the room lock.

### Milestones, files, and acceptance gates

1. **Catalogs and preserved data.** Update prisma/schema.prisma; add ordered
   migrations under prisma/migrations/ after the latest existing migration;
   prisma/foundation-seed.ts; prisma/reset-testing.ts; inventory DTO/service/
   controller/module/examples. Add admin guards and audit actions/targets in
   src/audit/audit.constants.ts.
   Backfill every distinct existing unit verbatim as catalog data rather than
   renaming historical codes; report invalid direct-write values for remediation.
   Gate: FK integrity, seed replay preserves edits, unit/material compatibility.

2. **Room standards and configuration.** Update
   src/accommodations/accommodations.controller.ts,
   src/accommodations/dto/accommodations.dto.ts, and
   src/accommodations/accommodations.module.ts for type standards and unit
   additions, src/housekeeping configuration
   contracts, and shared inventory configuration methods. Add unique references,
   version checks, audit, and canonical-unit validation. Gate: four pillows plus
   two room additions produces six expected pillows and zero stock movements;
   task-type supplies remain separate.

3. **Snapshots, stacking, and checkout.** Update src/housekeeping/housekeeping.service.ts,
   controller/DTO/examples; src/reservations/reservation-stays.service.ts;
   schema constraints and legacy task backfill. Add task-level material
   requirements, creation-time template merging, pending-task replacement, and
   task response material details. Existing CHECKOUT maps to
   POST_CHECKOUT and MANUAL to GENERAL; historical/started tasks use legacy
   handling and receive no automatic requirements or issues. Gate: one generated
   task per room/reservation; multiple pending but one in progress; all block
   check-in; stock shortages do not stop checkout.

4. **Start and task actions.** Extract transaction-aware movement posting from
   src/housekeeping-inventory/housekeeping-inventory.service.ts without changing
   generic movement semantics. Add previews, inspection, versions, atomic start,
   extra issue, and pending amendments. Read-only start/completion previews, the
   room inventory read model, and saved room-target delta issue quantities are
   implemented; persisted confirmed-usable inspection and operation replay are
   implemented. Stale-preview version enforcement is implemented. Gate: stock conservation and atomic rollback, empty
   requirements, competing room starts, replay and reassignment.

5. **Completion, cancellation, and processing.** Implement disposition DTOs/
   records and preview/commit contracts in src/housekeeping/_, inventory holding
   reads/settlement in src/housekeeping-inventory/_, and room-locked readiness in
   reservation-stays.service.ts. Completion dispositions, cancellation
   settlement, replacement tasks, and administrator readiness verification are
   implemented. The generic positive-holdings read model supports processing
   queues, processing transfers detach destination holdings from completed
   tasks while retaining movement/disposition history, and completion
   atomically replenishes any room-target deficit. Central-stock shortage
   rolls the completion transaction back and leaves the task in progress.
   Gate: retained pillows remain in the room; laundry can return later;
   cancellation cannot silently clear readiness; stale previews and repeated
   completion never duplicate stock movements.

6. **Handoff and rollout.** Synchronize docs/frontend-integrations/housekeeping-inventory.md,
   a canonical housekeeping workflow guide, docs/README.md, test fixtures,
   Swagger, and active plan. Admin frontend implementation must cover room-type
   tables, room board, inspection/start, extra actions, completion, and processing.
   Gate: backend contract proof, frontend rendered workflow proof, and deployed
   proof recorded separately; archive only after required gates pass.

### Verification matrix

Extend src/housekeeping/housekeeping.service.spec.ts,
src/housekeeping-inventory/housekeeping-inventory.service.spec.ts,
src/reservations/reservation-stays.service.spec.ts,
test/housekeeping.e2e-spec.ts, test/housekeeping-inventory.e2e-spec.ts,
test/reservation-stays.e2e-spec.ts, and accommodation route tests.

Cover task material snapshot creation; room standard and unit-addition merging;
template changes after task creation; pending material replacement; inactive
or unknown material rejection; all-shortages reporting; no partial issue;
successful snapshot-based start; checkout snapshots; multi-room checkout;
same-room task stacking; competing starts; per-task
work supplies versus shared room targets; saved standard revisions; existing
holdings; unknown physical stock; partial consume/return; KEEP_IN_ROOM; laundry
return after completion; missing/disposal permissions; retired records; admin
edit races; zero requirements; legacy task retries; cancellation replacement;
check-in/task creation races; concurrent generic movement/completion; operation
replay; and conservation of decimal balances.

Extend scripts/verify-housekeeping-inventory.mjs for approved disposable-database
migration, constraint, concurrency, and rollback checks. Confirm the current
verifier's isolation before running. Mocked HTTP tests do not prove database
concurrency.

Commands: npx prisma generate; npm run lint; npm test -- --runInBand;
npm run build; npm run test:e2e -- --runInBand; git diff --check.
Run focused suites per milestone before full gates. No reset/seeding or live
verification against an operational database without explicit target approval.

### Deployment and rollback

Expand schema and backfill first. Preflight existing references/duplicate keys;
do not delete or reset data to satisfy constraints. Database migration failure
must leave observable, recoverable state; test transactional SQL and partial
migration recovery before release.

Deploy compatible API/read contracts and update the frontend before requiring
new start/completion payloads. Drain old backend writers before enabling stacking
and automatic issue. Old clients that submit unknown free-text units require a
coordinated upgrade even though the response field shape stays unchanged.

Rollback application features using a schema-compatible release; preserve
catalogs, requirements, dispositions, and ledger history. Do not restore the
old one-open-task index while multiple tasks exist. Never restore old task start/
completion writers after automatic issue without a compatibility assessment.
No destructive down migration is implicit.

### Definition of done and current record

All six milestones have aligned schema, DTOs, examples, tests, audit, permissions,
and consumer guides. Operational actions are available through the task contract,
inventory balances conserve quantity, room readiness is protected, and legacy
history remains readable. Required local/database/frontend/deployed gates have
separate recorded results. No dependencies are added without prior discussion.

Current record: the snapshot, room-target, room-inspection, task-operation, and
task-version slices were
applied to the configured development database with migrations
`20261031020000_housekeeping_task_material_snapshots`,
`20261031030000_housekeeping_task_room_targets`,
`20261031040000_housekeeping_task_room_inspections`, and
`20261031050000_housekeeping_task_operations`, and
`20261031060000_housekeeping_task_versions`, then foundation seed replay
completed successfully under Node 24. The focused housekeeping and inventory
service suites passed (56 tests); the current backend slice also builds
successfully. The focused housekeeping HTTP E2E suites passed (17 tests).
The full unit suite was run locally: 91 suites and 1,048 tests pass; two
Windows symlink security cases fail before application code with `EPERM`
because this environment cannot create symbolic links. Build and
`git diff --check` pass. Current local gates also pass: full lint, format check,
and full E2E (36 suites, 293 tests). Approved disposable-database migration,
constraint, concurrency, and rollback verification passed against the isolated
Docker PostgreSQL database; all six verifier assertions passed and the
synthetic schema was removed. Frontend rendered proof, deployed proof, and
final rollout gates remain open by scope.

## Previous completed plan

[Booking Changes: Payment-Gated Amendments, Refund Timing, and Cancellations](./archives/2026-10-30-booking-changes-payment-gated-amendments.md)
