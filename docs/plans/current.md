# Active Plan

## Draft: Housekeeping Task Types and Inventory-Driven Execution

**Status:** Decisions accepted; implementation not started.

### Objective

Extend the existing checkout-generated and manual housekeeping tasks with
configurable task types, task-type inventory defaults, room-specific additions,
and task-linked inventory execution without double deductions or silently
changing historical work.

### Current baseline

- Checkout already creates or reuses one housekeeping task per distinct
  currently occupied accommodation unit.
- `HousekeepingTask.source` currently distinguishes `CHECKOUT` and `MANUAL`.
- `PENDING` and `IN_PROGRESS` are the open states, with a database constraint
  allowing only one open task per accommodation unit.
- Task start currently changes only task status and timestamps; it does not
  issue inventory.
- Inventory already has transactional movements, room/task holdings, source
  holding validation, and idempotency keys.
- Any open housekeeping task currently blocks check-in with `UNIT_NOT_CLEAN`.

### Recommended classification decision

Keep provenance and work classification as separate concepts:

- Preserve the existing `source` contract as `CHECKOUT` or `MANUAL` for now.
  Do not collapse `CHECKOUT` into a generic `AUTO`; the trigger matters for
  audit, filtering, and future scheduled/system-created work.
- Add a database-backed, configurable `taskType` relation seeded initially with
  records such as `POST_CHECKOUT`, `ROUTINE_CLEANING`, `DEEP_CLEANING`, and
  `GENERAL`; do not implement task types as a TypeScript or Prisma enum.
- Do not remove `source` unless the API is intentionally versioned and the
  frontend no longer needs to distinguish why the task was created.
- Existing `CHECKOUT` tasks migrate to `POST_CHECKOUT`. Existing `MANUAL`
  tasks should migrate to a neutral `GENERAL` type with no inventory defaults;
  do not retroactively assign routine-cleaning materials to historical tasks.

This keeps the smallest compatible change: `source` answers “how did this task
enter the system?” and `taskType` answers “what work is this task for?”

### Accepted product decisions

1. Allow multiple open tasks to be stacked for the same accommodation unit.
   Each task has its own type, source, assignee, lifecycle, requirements, and
   inventory movements.
2. Keep `source` as `CHECKOUT` or `MANUAL` and add a separate configurable
   `taskType`. Do not replace source with generic `AUTO`/`MANUAL` or remove it.
3. Checkout creates the post-checkout task even when inventory is unavailable.
   Inventory is resolved when work starts; the task remains pending until its
   required issue succeeds.
4. Completing a task opens an inventory-reconciliation prompt. The user chooses
   what happens to outstanding holdings: return to stock, consume, transfer to
   laundry/maintenance, or dispose with a reason.
5. Only administrators can configure task types, default inventory, and
   room-specific additions. Housekeepers execute and reconcile tasks.
6. Every task type blocks check-in while it is open. Any `PENDING` or
   `IN_PROGRESS` task for the room produces `UNIT_NOT_CLEAN`.
7. Administrators can create and manage unit-of-measure types. Materials and
   task requirements select an active unit from this catalog instead of using
   arbitrary free text.

The implementation will use atomic failure for a start that cannot issue all
required inventory. It will not allow partial initial issuance or completion
while the task's outstanding holdings are left without an explicit disposition.

### Implementation plan

#### Part 1 — Task-type catalog and configuration contract

Files expected to change:

- `prisma/schema.prisma`
- a new migration under `prisma/migrations/`
- `src/housekeeping/dto/housekeeping.dto.ts`
- `src/housekeeping/housekeeping.controller.ts`
- `src/housekeeping/housekeeping.service.ts`
- `src/housekeeping/housekeeping.module.ts`
- `prisma/identity-definitions.ts`
- `src/housekeeping/housekeeping.examples.ts`

Add:

- `HousekeepingTaskType` with immutable code, display name, active status,
  default priority, and the selected check-in-blocking policy;
- task-type inventory defaults keyed by material and decimal quantity;
- room-specific inventory requirements keyed by accommodation unit;
- a controlled unit-of-measure catalog with admin-managed types such as
  `PIECE`, `SET`, `BOTTLE`, `BOX`, `LITER`, or resort-specific units;
- manager/admin-only create, update, deactivate, and read routes;
- no deletion of task types or configured materials once referenced.

Seeded task types are initial catalog data, not fixed application code. The
application may depend on the stable seeded `POST_CHECKOUT` code for automatic
checkout creation, while administrators can add, rename, activate, or
deactivate other task types through protected catalog routes. Codes remain
immutable and referenced task types are never deleted.

Replace the current one-open-task-per-unit unique index with ordinary task
indexes. Preserve filtering for open tasks and make the check-in query reject a
room when any open task remains. Add a stable duplicate guard for the generated
checkout task for the same reservation and accommodation unit; stacking must not
turn a retried checkout into duplicate post-checkout tasks.

Configuration must reject inactive materials, inactive units of measure, zero or
negative quantities, duplicate material lines, and incompatible unit data.
Unit codes are immutable and normalized to uppercase; display names may be
edited prospectively. Referenced units are deactivated rather than deleted.

Add admin-only unit-of-measure operations:

- list active and inactive unit types;
- create a unit code and display name;
- update a display name or status, but never change the code;
- prevent deactivation when it would make a new material or configuration
  invalid, while preserving the unit on existing materials and historical task
  requirements.

The initial catalog is seeded with common count, package, and volume units. A
custom resort unit can be added without a code deployment. Unit conversion is
out of scope: one material and its task requirements use one canonical unit.

#### Part 2 — Task-instance requirement snapshots

Add a task-level requirement table rather than reading templates dynamically.
At task creation:

1. Load the task-type defaults.
2. Load the room-specific additions.
3. Merge by material ID, adding quantities when the same material appears in
   both sources.
4. Snapshot material ID, quantity, unit-of-measure code, and requirement origin
   onto the task.

Template or room changes must not rewrite existing tasks. Multi-room checkout
creates one post-checkout task and one independent requirement snapshot per
occupied room, while other existing tasks for the same room remain separate.

#### Part 3 — Checkout and manual task creation

Update `createCheckoutTasks` so the existing transactional behavior remains:

- one task per distinct occupied room;
- a new post-checkout task even when other open tasks already exist;
- no duplicate post-checkout task for the same reservation and room;
- `source: CHECKOUT` and `taskType: POST_CHECKOUT` for a new checkout task;
- requirement snapshot created in the same transaction;
- no inventory deduction at checkout.

Do not reuse or silently convert an existing manual task. A pending manual task,
an in-progress manual task, and a post-checkout task are separate stack entries.
The existing room-level open-task conflict response must be removed or replaced
with the new duplicate-checkout guard.

Manual task creation must choose a task type or use the approved neutral/default
type. It must snapshot requirements at creation.

#### Part 4 — Atomic start and initial inventory issue

Extend the existing task-start transaction so it:

1. Locks the task and required materials in deterministic order.
2. Verifies all required materials are active and available.
3. Posts one idempotent initial `ISSUE` movement for the task requirements.
4. Creates room holdings linked to the task.
5. Changes the task to `IN_PROGRESS` only if all inventory work succeeds.

If any required material is short, task creation is unaffected, but start fails
atomically with a visible shortage and the task remains `PENDING`. Admin stock
receipt/adjustment or an explicitly authorized requirement change must resolve
the shortage before retrying start.

Automatic retries must return the same result without issuing the initial
requirements twice. A task already marked `IN_PROGRESS` must verify that its
initial issue exists rather than blindly issuing again.

#### Part 5 — Additional use and reconciliation

Use the existing movement model with stricter task linkage for task-related
actions:

- additional material from stock: `ISSUE`;
- unused material: `RETURN_TO_STOCK`;
- used consumables: `CONSUME`;
- reusable items sent for processing: `TRANSFER`;
- lost or damaged items: `DISPOSE` with a reason.

Keep `ADJUSTMENT_IN` and `ADJUSTMENT_OUT` for manager stock corrections, not
ordinary housekeeping usage. Additional material used during work is an
explicit task-linked issue and must not be hidden inside a generic adjustment.

Replace the current completion-without-inventory behavior with a completion
reconciliation flow:

1. The frontend opens a disposition prompt for every outstanding task holding.
2. The user supplies exact quantities and dispositions for each holding.
3. The backend validates that the full outstanding quantity is covered exactly.
4. The backend posts the required return, consume, transfer, and disposal
   movements and marks the task `COMPLETED` in one transaction.

The prompt may support partial dispositions across multiple destinations, but
the task cannot complete while any quantity remains undisposed. If a task must
finish before inventory is physically returned, add a separate reconciliation
status rather than silently leaving the task financially/physically open.

Add explicit cancellation behavior. Cancellation must not silently restore,
consume, or discard issued holdings. Require reconciliation before cancellation,
or use a separate authorized cancellation-resolution flow that records the
disposition in the same transaction.

#### Part 6 — Unit-of-measure catalog and integration

Make the controlled unit catalog below a first-class dependency of materials,
task templates, room requirements, and task snapshots:

- task templates and room requirements use the material's canonical unit code;
- task requirements snapshot that unit code;
- material unit changes are blocked once the material is referenced by a task
  template or room requirement, even if it has no stock movement yet;
- material creation and update use the active unit catalog and expose the
  selected unit as a dropdown value in the frontend;
- the unit catalog has its own DTOs, service methods, protected routes, seed
  data, Swagger examples, and focused tests;
- no automatic conversion is introduced.

#### Part 7 — Verification and handoff

Add focused service and E2E coverage for:

- source/type response compatibility;
- migration of existing checkout/manual tasks;
- multiple open tasks for one room and check-in blocking while any remain;
- multi-room checkout and independent task requirements;
- default-plus-room quantity merging;
- template changes not rewriting existing tasks;
- existing open manual task behavior;
- insufficient stock and atomic rollback;
- concurrent starts of tasks using the same material;
- repeated start requests and duplicate movement prevention;
- start with insufficient stock and later retry after stock resolution;
- completion prompt validation and atomic return/consume/transfer/disposal;
- cancellation with outstanding holdings;
- check-in blocking while any stacked task remains open;
- permissions and inactive configuration data.

Update the canonical housekeeping frontend guide, Swagger examples, seed/reset
fixtures, and the active plan together. Run `npx prisma generate`, focused
housekeeping tests, the approved disposable-database migration/concurrency
checks, `npm run lint`, `npm run build`, and `git diff --check`.

### Explicitly out of scope

- supplier purchasing and purchase orders;
- cost accounting or valuation;
- barcode/expiry tracking;
- automatic unit conversion or cross-unit quantity normalization;
- payroll or staff scheduling changes;
- automatic task prioritization or dependency ordering between stacked tasks.

## Controlled Units of Measure for Housekeeping Inventory

**Status:** Planned; implementation not started.

### Objective

Replace free-text housekeeping-material units with a controlled, dropdown-backed
catalog. Authorized inventory managers may add resort-specific units, while
material creation and updates accept only active catalog entries.

### Current behavior and constraints

- `HousekeepingMaterial.unitOfMeasure` is currently a free-form uppercase string
  accepted by the create and update Zod DTOs.
- The database stores it as `VARCHAR(32)`.
- Material, holding, and movement quantities are decimal strings, and movement
  arithmetic does not convert between units.
- Existing API responses expose the unit as `unitOfMeasure`, including movement
  lines. Preserve that response field and use the catalog code as its value.
- Existing examples and test fixtures use values such as `PIECE`, `LITER`, and
  `BOTTLE`.
- The existing `housekeeping-inventory:manage` permission already covers
  creating and updating materials. Do not introduce a new role or permission
  for this milestone.

### Product decisions

1. Use a database-backed unit catalog instead of a hardcoded TypeScript/Prisma
   enum. This keeps the form controlled without requiring a deployment for a
   resort-specific unit such as `SACK` or `CANISTER`.
2. Each unit has an immutable uppercase `code`, a display `name`, and an
   `ACTIVE`/`INACTIVE` status. Units are deactivated, never deleted.
3. Seed an initial catalog containing at least `PIECE`, `SET`, `PAIR`, `BOTTLE`,
   `BOX`, `PACK`, `BAG`, `ROLL`, `LITER`, and `KILOGRAM`.
4. A material uses exactly one unit code. Do not add conversion factors or
   cross-unit arithmetic in this milestone; users must count a material
   consistently in its selected unit.
5. A material may change units only before its first stock movement. Once
   movement history exists, the unit is immutable even if current stock returns
   to zero, so historical quantities remain interpretable.
6. Existing materials retain their current codes during migration. Unknown
   existing values must be reported and resolved before the foreign-key
   constraint is added; do not silently rename or discard historical data.

### API and data design

#### Expand

- Add a `HousekeepingMaterialUnit` model and status enum to
  `prisma/schema.prisma`.
- Keep `HousekeepingMaterial.unitOfMeasure` mapped to the existing database
  column and relate it to the catalog's unique `code`, preserving the current
  public API shape.
- Add migration
  `prisma/migrations/20261030040000_housekeeping_material_units/migration.sql`
  to:
  - create the unit status enum and catalog table;
  - insert the initial seed units idempotently;
  - normalize existing unit values to the current uppercase representation;
  - verify every existing material maps to a catalog code;
  - add the foreign key only after the data check succeeds.
- Add an idempotent TypeScript seed path in `prisma/foundation-seed.ts` (and
  ensure `prisma/reset-testing.ts` recreates the units after its table reset)
  so fresh development/test databases do not depend only on migration data.

#### Catalog endpoints

Add routes under `housekeeping/material-units` in the existing housekeeping
inventory module:

- `GET /housekeeping/material-units` — list active units for dropdowns; users
  with `housekeeping-inventory:read` can read them.
- `POST /housekeeping/material-units` — create a unit; require
  `housekeeping-inventory:manage`.
- `PATCH /housekeeping/material-units/:id` — update display name or status;
  code remains immutable; require `housekeeping-inventory:manage`.
- No delete endpoint.

Use the existing controller/service/module files unless the implementation
proves a separate service is necessary:

- `src/housekeeping-inventory/housekeeping-inventory.controller.ts`
- `src/housekeeping-inventory/housekeeping-inventory.service.ts`
- `src/housekeeping-inventory/housekeeping-inventory.module.ts`
- `src/housekeeping-inventory/dto/housekeeping-inventory.dto.ts`
- `src/housekeeping-inventory/housekeeping-inventory.examples.ts`

#### Material validation

- Replace the current arbitrary-string acceptance in the create/update DTO
  boundary with the existing string code format plus service-side catalog
  validation, because active/inactive state is database-backed.
- Reject unknown or inactive codes for new materials and unit changes with a
  structured validation/conflict response.
- Permit an existing material to remain readable when its unit is later
  deactivated, but do not allow a material to switch to an inactive unit.
- In the update service, lock the material, detect whether any movement history
  exists, and reject unit changes after the first movement.
- Keep all existing quantity, holding, movement, idempotency, and audit rules
  unchanged.

### Test and fixture work

Update or add focused coverage in:

- `src/housekeeping-inventory/housekeeping-inventory.service.spec.ts`
  - catalog list/create/update behavior;
  - duplicate code rejection;
  - inactive/unknown code rejection;
  - unit immutability after movement history;
  - preservation of an inactive unit on an existing material.
- `test/housekeeping-inventory.e2e-spec.ts`
  - route authentication and permission gates;
  - dropdown catalog response;
  - material requests using valid and invalid unit codes;
  - catalog status and material-update conflicts.
- `src/housekeeping-inventory/housekeeping-inventory.examples.ts`
  - catalog Swagger examples and unchanged material/movement examples.
- `prisma/reset-testing.ts`
  - seeded units and at least one material per representative unit family.

Add migration/data assertions for:

- all pre-existing `unit_of_measure` values mapping to catalog codes;
- no material referencing an inactive or missing unit after migration;
- rerunning the seed being harmless;
- rollback preserving the original string column and material quantities.

### Frontend contract handoff

After backend verification, update or create the canonical guide at
`docs/frontend-integrations/housekeeping-inventory.md` with:

- the unit-catalog endpoint and response shape;
- material form dropdown behavior;
- manager-only unit creation/deactivation behavior;
- the rule that a material's unit cannot change after movement history;
- the fact that no automatic conversion is supported.

The frontend should display the catalog `name` and submit the immutable `code`.
It should not allow arbitrary free-text unit values.

### Verification sequence

1. Run the focused DTO, service, and controller tests while implementing.
2. Run `npx prisma generate` after schema changes.
3. Run the migration against an explicitly approved disposable test database,
   then inspect catalog rows, existing material references, and the foreign key.
4. Run the focused housekeeping E2E suite against that database.
5. Run `npm run lint`, `npm run build`, and the relevant housekeeping tests.
6. Run `git diff --check` and review the final diff for API compatibility,
   migration idempotency, and unrelated changes.

### Rollback and release boundary

- Release first with the catalog table, seeded codes, API validation, and
  existing `unitOfMeasure` response shape together; do not deploy a frontend
  dropdown before the catalog endpoint is available.
- If a mixed-version deployment is possible, the old client can continue
  sending existing string codes because the public field is unchanged.
- Roll back application code before considering database rollback. Do not drop
  the catalog table or foreign key automatically; that is a separately
  authorized destructive migration and would remove the new validation guard.
- Do not add unit conversion, supplier/purchasing workflows, cost tracking,
  barcode support, or inventory reporting changes in this milestone.

### Definition of done

- Existing materials and historical movements remain readable with unchanged
  quantities and API field names.
- New and edited materials can select only active catalog units.
- Authorized managers can create and deactivate units without deleting history.
- Unit changes are blocked after the first movement.
- Migration, seed, DTO, service, controller, Swagger examples, tests, and the
  frontend integration guide agree on the same unit-code contract.
- Focused tests, lint, build, migration checks, and diff checks pass.

## Previous completed plan

The booking-change backend implementation and deployment contract were completed
in [`docs/plans/archives/2026-10-30-booking-changes-payment-gated-amendments.md`](./archives/2026-10-30-booking-changes-payment-gated-amendments.md).
