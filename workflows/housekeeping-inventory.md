# Housekeeping and Inventory Workflow

**Document status:** Review draft

**Scope:** Current backend workflow for housekeeping tasks, room contents,
materials, inventory movements, processing locations, checkout, check-in
readiness, and cancellation.

This document is intended to be reviewed as a business-workflow document. It
describes what the system does, what staff should do, what is automatic, what
requires confirmation, and which database records are affected. Frontend
screens are described conceptually; the actual frontend implementation and
deployment verification are separate work.

The current API contract is documented in
[`docs/frontend-integrations/housekeeping-inventory.md`](../docs/frontend-integrations/housekeeping-inventory.md).
The implementation plan is in [`docs/plans/current.md`](../docs/plans/current.md).

## 1. Operating model

The system separates expected room contents from physical stock:

| Concept | Meaning | Example |
| --- | --- | --- |
| Material unit | The canonical unit attached to a material | `PIECE`, `LITER`, `BOX` |
| Material | A tracked inventory item | Pillow, bath towel, detergent |
| Room standard | Expected quantity for every room in an accommodation type | Every Deluxe room has 4 pillows |
| Room addition | Extra expected quantity for one physical room | Room DLX-01 has 2 additional pillows |
| Task-type supply | Work material normally used by a task type | 0.25 L detergent for deep cleaning |
| Task snapshot | Frozen requirements copied onto a task at creation | This task requires 6 pillows and 0.25 L detergent |
| Room target | Expected reusable/room content quantity used for inspection and reconciliation | Room target is 6 pillows |
| Holding | A positive quantity currently located somewhere | 6 pillows in room DLX-01 |
| Movement | An append-only inventory event | Issue 2 pillows to a room |
| Task disposition | The staff decision for an issued holding at completion | Keep in room, return, consume, transfer, dispose |

The central inventory balance is authoritative for stock. Room standards,
room additions, task templates, and task snapshots are configuration or
historical requirements. They do not create stock and do not directly change
inventory balances.

## 2. Task concepts and states

### 2.1 Source and type

The task has both a source and a type:

- `source` explains how the task entered the system:
  - `CHECKOUT`: generated from a guest checkout;
  - `MANUAL`: created by staff or generated as replacement work.
- `taskType` explains the work:
  - `POST_CHECKOUT`;
  - `ROUTINE_CLEANING`;
  - `DEEP_CLEANING`;
  - `GENERAL`.

Source and type are not interchangeable. A manual task can use
`POST_CHECKOUT`, and a replacement task may have `MANUAL` source while keeping
the original cleaning type.

### 2.2 Task states

```text
PENDING -> IN_PROGRESS -> COMPLETED
    |          |
    +--------> CANCELLED
```

- `PENDING`: task exists and may be assigned, edited when allowed, inspected,
  and started. No automatic task-start inventory issue has been committed.
- `IN_PROGRESS`: the task has passed inspection and its required start issue
  has been committed. Only one task may be in progress for a room.
- `COMPLETED`: all task-linked outstanding holdings were settled and any final
  room-target reconciliation succeeded.
- `CANCELLED`: the task is stopped. Any issued holdings must be settled as
  part of cancellation unless an administrator verifies room readiness.

Multiple pending tasks may stack for one room. Any pending or in-progress task
blocks check-in for that room. The database prevents more than one
in-progress task for a physical room.

## 3. Database model overview

The following tables form the unified workflow.

### 3.1 Configuration and catalog tables

| Table | Purpose | Typical writers |
| --- | --- | --- |
| `HousekeepingMaterialUnit` | Fixed unit catalog with code, optional symbol, and active status | Admin |
| `HousekeepingMaterial` | Tracked material catalog, kind, unit, status, thresholds, and aggregate balances | Admin/inventory manager |
| `HousekeepingTaskType` | Configurable work types and their default priority/room-material behavior | Admin |
| `HousekeepingTaskTypeMaterial` | Default work-supply template for a task type | Admin |
| `AccommodationTypeMaterialStandard` | Expected room contents per accommodation type and material | Admin |
| `AccommodationUnitMaterialAddition` | Extra expected room contents for one physical room | Admin |
| `HousekeepingUnitTaskMaterialAddition` | Extra task supplies for one physical room and task type | Admin |

Units are selected through `unitId`; materials do not accept a free-form unit
string. Unit changes are restricted after movement history, configuration
references, or task snapshots exist. Inactive catalog records remain readable
for historical settlement but cannot be selected for new operations.

### 3.2 Task and snapshot tables

| Table | Purpose |
| --- | --- |
| `HousekeepingTask` | Room work item, source, type, status, priority, assignment, lifecycle timestamps, and version |
| `HousekeepingTaskMaterialRequirement` | Frozen material quantity required by one task |
| `HousekeepingTaskRoomMaterialTarget` | Frozen room-content target used for inspection and room reconciliation |
| `HousekeepingTaskRoomInspection` | Staff-confirmed usable, missing, and damaged quantities for each room target |
| `HousekeepingTaskDisposition` | Completion/cancellation decision for each issued holding |
| `HousekeepingTaskOperation` | Idempotent replay record for start, complete, and cancel actions |

The task snapshot is created when the task is created. Later changes to task
templates, room standards, room additions, or material catalog names do not
rewrite that task's requirements or targets.

### 3.3 Inventory and audit tables

| Table | Purpose |
| --- | --- |
| `HousekeepingMaterialMovement` | Append-only movement header, actor, type, task link, source movement, reason, and idempotency key |
| `HousekeepingMaterialMovementLine` | Per-material before/after quantity and holding lineage |
| `HousekeepingMaterialHolding` | Positive quantity located in a room, processing location, or general-use location |
| `AuditLog` | Security and business audit records for configuration, task, and inventory mutations |
| `User` | Actors, creators, approvers, and audit relationships |
| `StaffProfile` | Housekeeping eligibility, employment status, department, and assignment scope |
| `StaffDepartment`, `DepartmentManager` | Operational scope and manager authorization |
| `Reservation`, `ReservationUnitOccupancy`, `ReservationUnitAssignment` | Checkout, assigned rooms, occupancy, and check-in/check-out lifecycle |
| `AccommodationUnit`, `AccommodationType` | Physical room, room type, room status, standards, holdings, and housekeeping tasks |

Inventory balance fields on `HousekeepingMaterial` are aggregate values. The
holding and movement rows preserve the physical location and audit lineage.

## 4. Navigation and user responsibilities

The frontend should present one connected workflow, even though the backend
has separate routes.

### 4.1 Admin configuration area

Admins use this order:

1. Create or activate material units.
2. Create materials and choose the unit from the unit catalog.
3. Configure task types and their work-supply templates.
4. Configure accommodation-type room standards.
5. Configure physical-room additions.
6. Configure room/task supply additions where a specific room needs extra work
   supplies.
7. Review existing room holdings against the expected targets.

Configuration saves do not issue, return, dispose, or create stock. Existing
room contents must be counted and recorded separately during onboarding.

### 4.2 Housekeeping board

Housekeeping staff and supervisors use the board to:

1. Filter tasks by room, status, source, type, priority, reservation, and
   assignment.
2. Open a task and review its frozen material snapshot and room targets.
3. Assign or claim the task.
4. Open the start preview.
5. Inspect room contents and record usable, missing, and damaged quantities.
6. Start the task and wait for the automatic issue to succeed.
7. Perform cleaning and record additional movements if needed.
8. Open the completion preview.
9. Choose one complete disposition for every positive holding linked to the
   task.
10. Complete the task and refresh the task, room, holdings, and movements.

### 4.3 Inventory area

Inventory staff use the inventory area to:

- receive stock;
- issue additional materials;
- return unused material to stock;
- consume consumables;
- transfer reusable material to laundry or maintenance;
- dispose of damaged/lost material with permission and a reason;
- perform authorized adjustments;
- monitor positive holdings in rooms and processing locations;
- search movement history by task, room, material, creator, and date.

Normal task-start supplies should not be manually issued a second time. Manual
issue is for additional material, exceptional work, or a separate operational
need.

### 4.4 Front desk and checkout area

Front desk staff do not manually create the normal post-checkout task. The
checkout transaction creates it automatically for every occupied room. Front
desk staff should verify that checkout succeeded and hand the task queue to
housekeeping.

## 5. Initial configuration and onboarding workflow

### Step 1: Define units

An administrator creates or activates units such as `PIECE`, `PAIR`, `SET`,
`BOTTLE`, `BOX`, `PACK`, `BAG`, `ROLL`, `LITER`, and `KILOGRAM`. A material has
exactly one configured unit. The system does not perform unit conversion.

For example, `2` for a material whose unit is `LITER` means 2 liters. It does
not mean 2 bottles or 2 kilograms.

### Step 2: Define materials

For each material, configure:

- SKU;
- name and description;
- `CONSUMABLE` or `REUSABLE` kind;
- material unit;
- low-stock threshold;
- active/inactive state.

Inactive materials remain visible in historical tasks and movements but cannot
be used in new task requirements or new issues.

### Step 3: Define room standards

For every accommodation type, define the expected contents. Example:

| Material | Standard |
| --- | ---: |
| Pillow | 4 PIECE |
| Blanket | 2 PIECE |
| Bath towel | 4 PIECE |

For a physical room, add only the extra quantity that is unique to that room.
If the room has 2 additional pillows, its effective target is 6 pillows.
Room additions are additive and cannot subtract from the type standard in this
workflow.

### Step 4: Define task supplies

Task-type templates contain work supplies, not room contents. For example:

| Task type | Work supply |
| --- | --- |
| `POST_CHECKOUT` | 0.25 L disinfectant |
| `DEEP_CLEANING` | 0.5 L detergent |
| `GENERAL` | Materials explicitly configured for general work |

For task types configured to include room materials, room standards and room
additions become room targets. The same material must not be counted as both a
room target and a task supply in one configuration.

### Step 5: Establish real holdings

Expected quantities are not physical stock. During onboarding:

1. Count central stock and room contents.
2. Use authorized stock-in or opening-stock operations for quantities that are
   physically present but not yet recorded.
3. Link room quantities to the correct room holdings.
4. Record discrepancies through authorized adjustment workflows.

Do not seed a room's physical holdings from its standard automatically. Doing
so would double-count stock and make the room appear clean without inspection.

## 6. Automatic checkout workflow

### Trigger

The reservation checkout transaction is the automatic trigger.

### Processing sequence

1. The system validates normal checkout requirements, including occupants,
   balances, rentals, and stay rules.
2. It finds every distinct room occupied by the reservation.
3. It creates one `CHECKOUT` housekeeping task per occupied room.
4. Each task uses the `POST_CHECKOUT` task type.
5. Each task snapshots task supplies, applicable room standards, physical-room
   additions, and any configured room/task additions.
6. The checkout commits without reserving or deducting inventory.
7. The tasks appear as separate room work items on the housekeeping board.

### Multi-room checkout

A checkout involving three rooms creates three separate tasks. Each task has
its own room, snapshot, assignment, inspection, issue, and completion
lifecycle. One room's material shortage does not prevent task creation for the
other rooms and does not roll back checkout merely because inventory is low.

### Retry behavior

Checkout retry uses the reservation/room identity to prevent duplicate
checkout tasks. A retry returns or preserves the existing task rather than
creating another task for the same reservation-room combination.

### Interaction with existing tasks

Checkout does not reuse a manual task or merge it into an existing task. It
creates a separate checkout task. Pending tasks may therefore stack. The room
remains blocked until all open tasks are handled according to the readiness
rules.

## 7. Manual task workflow

Manual task creation is used for routine cleaning, deep cleaning, repairs that
need housekeeping coordination, guest requests, or replacement work.

1. A user with task-create permission selects a room.
2. The user selects an active task type, or uses `GENERAL` when appropriate.
3. The user enters priority and notes.
4. The user may add task-specific materials.
5. The backend resolves current templates and room configuration.
6. The backend merges duplicate material lines by material and saves a frozen
   task snapshot.
7. The task is created as `PENDING` with no inventory deduction.

Manual tasks may stack in a room. Creating a task does not claim the room or
start work. A user must assign/claim and start it later.

### Additional materials on manual creation

Additional materials are saved into the task snapshot. They are not issued at
creation. They are included in the normal start shortage check and are issued
atomically when the task starts.

### Pending requirement replacement

The complete pending snapshot can be replaced through the task materials
route. This is a final-list replacement, not a change to the task type or room
templates. An administrator can also amend a pending snapshot with a reason
after a shortage or approved exception. The amendment is audited and increments
the task version.

Started, completed, and cancelled task supply history is not silently rewritten.

## 8. Assignment, inspection, and starting work

### Assignment

The task can be assigned by an authorized supervisor or claimed by an eligible
linked housekeeping employee. Assignment does not issue inventory.

The system checks staff status, employment dates, housekeeping department
eligibility, leave/duty conditions, and manager scope where applicable.

### Start preview

The start preview is read-only. It shows:

- the frozen task requirements;
- room targets;
- current positive room holdings;
- material availability;
- issue quantities;
- shortages;
- whether room inspection is required;
- blockers such as assignment or competing in-progress work.

The preview is advisory and does not write movements or inspections.

### Room inspection

For every saved room target, staff must record:

- usable quantity;
- missing quantity;
- damaged quantity;
- optional note.

The three quantities must equal the saved room target. Missing and damaged
quantities are inspection facts. They do not automatically create disposal,
adjustment, or damage charges.

### Start issue calculation

For each material:

```text
room-target issue = max(0, saved room target - confirmed usable room quantity)
work-supply issue = saved task requirement not represented by the room target
total issue = room-target issue + work-supply issue
```

Laundry and maintenance holdings are not counted as usable room stock. Existing
positive room holdings are counted according to the inspection decision. An
untracked physical count does not silently become inventory.

### Start commit

The start command performs one transaction:

1. Re-read the task and version.
2. Check operation replay and expected version.
3. Check assignment and staff eligibility.
4. Validate the complete room inspection.
5. Check every required material before writing any issue.
6. Lock the room, task, materials, and relevant holdings in the defined order.
7. Create one issue movement when there is a positive issue quantity.
8. Create destination room holdings linked to the task.
9. Save inspection rows.
10. Set the task to `IN_PROGRESS` and increment its version.
11. Write the audit and operation replay record.

If any material is short, the entire transaction fails. There is no partial
issue, no partial holding, no saved inspection, and no status change.

## 9. Work-time material workflows

### 9.1 Additional issue linked to a task

Staff may manually issue additional materials while a task is pending or in
progress when the movement is valid and authorized.

The additional issue:

- creates a normal inventory movement;
- creates a holding at the destination;
- links the holding to the task when the destination is the task room;
- does not change the task's original material snapshot;
- appears in the completion preview as an outstanding task holding.

Therefore, the task learns about the additional material through its linked
holding, not by changing the historical requirement snapshot. The material
must still be fully dispositioned before completion.

New issue movements linked to completed or cancelled tasks are rejected.

### 9.2 Return unused material

Use `RETURN_TO_STOCK` with the exact source holding and quantity. The source
holding is reduced, the available stock is restored, and the movement retains
the original issue lineage.

Task completion requires the full holding quantity to be settled. Partial
settlement is not accepted as a completed disposition.

### 9.3 Consume material

Use `CONSUME` only for consumable materials. It reduces the in-use quantity but
does not create a new positive destination holding.

Reusable materials cannot be consumed through this workflow.

### 9.4 Keep material in the room

`KEEP_IN_ROOM` is a task disposition, not a new inventory issue. It:

- confirms that the material remains in the correct task room;
- detaches the holding from the task;
- leaves the physical room holding and in-use balance unchanged;
- preserves the original movement lineage.

It cannot be used for a holding in another room or a laundry/maintenance
location.

### 9.5 Transfer to processing

Use `TRANSFER` for reusable material sent to `LAUNDRY` or `MAINTENANCE`.

The source room holding is reduced. The destination processing holding is
created without a task association, but the movement and task disposition
retain the original task link for history. The processing holding remains
positive and can be found through the material-holdings queue.

### 9.6 Dispose or adjust

`DISPOSE`, `ADJUSTMENT_IN`, and `ADJUSTMENT_OUT` require the appropriate
inventory permission. Disposal requires a reason. A missing/damaged report by
itself does not write off stock.

If housekeeping staff do not have adjustment permission, they record the
exception in the task notes or request administrator resolution. They must not
simulate disposal by deleting a holding or changing a quantity directly.

## 10. Completion workflow

### Completion preview

Before completion, the user opens the completion preview. It lists all positive
holdings currently linked to the task, including additional manually issued
materials.

The user must inspect the actual state of each holding before submitting the
completion request.

### Required disposition rule

Every positive holding linked to the task requires exactly one full-quantity
disposition:

| Disposition | Allowed use | Result |
| --- | --- | --- |
| `CONSUME` | Consumable material used during work | Removes in-use quantity |
| `RETURN_TO_STOCK` | Unused usable material returned centrally | Restores available stock |
| `KEEP_IN_ROOM` | Material left in the same task room | Detaches task, keeps room holding |
| `TRANSFER` | Reusable material sent to laundry/maintenance | Creates processing holding |
| `DISPOSE` | Authorized loss/damage write-off | Removes holding with reason |

Completion rejects the request when:

- a task holding is omitted;
- a holding is referenced twice;
- the quantity is partial;
- the source holding belongs to another task/context;
- the disposition is incompatible with the material kind;
- a transfer has no processing destination;
- disposal has no reason;
- the user lacks the required permission.

### Atomic completion sequence

The backend performs completion in one transaction:

1. Lock the room and task.
2. Check operation replay and `expectedVersion`.
3. Confirm the task is in progress and the user can operate it.
4. Re-read all positive task holdings.
5. Validate every disposition.
6. Post each required settlement movement or detach a keep-in-room holding.
7. Recalculate the room's current quantity against each saved room target.
8. If a room-target deficit exists, issue existing central stock to the room
   with the destination holding detached from the completed task.
9. If central stock is insufficient, roll back all completion settlements and
   leave the task `IN_PROGRESS`.
10. Set the task to `COMPLETED` and increment its version.
11. Save disposition, movement, audit, and operation records in the same
    transaction.

The completion issue restores the room target; it does not create new stock.
It is not a replacement for an inventory stock-in operation.

## 11. Processing and return workflow

### Processing queue

Inventory or laundry staff use the positive holdings queue filtered by:

- `location=LAUNDRY`;
- `location=MAINTENANCE`;
- material;
- room;
- task;
- pagination.

The queue shows the material, quantity, origin movement, source room, and task
history where available.

### Clean/repaired return

When reusable material is cleaned or repaired, staff choose the next physical
destination:

- `RETURN_TO_STOCK` when it returns to central available stock;
- `TRANSFER` to a room when it is being placed in a room;
- `ISSUE` to a room when the material is issued as part of an active task.

The return operation uses the processing holding as its source and must not
exceed its positive quantity. It preserves movement lineage and does not
silently change a historical task snapshot.

### Processing failure

If material is damaged or lost during processing, staff use an authorized
disposal or adjustment operation with a reason. A failed processing operation
must not delete the holding or make it disappear from the queue.

## 12. Cancellation and replacement workflow

### Pending cancellation

A pending task may be cancelled with a reason. It normally has no start issue,
so there are no task holdings to settle.

If it is the last open cleaning task for the room, the system creates a
replacement blocking task unless an administrator verifies that the room is
ready.

### In-progress cancellation

An in-progress task may be cancelled only after all of its positive holdings
are fully dispositioned. Cancellation uses the same disposition rules as
completion and is atomic.

It never silently returns, consumes, transfers, keeps, or disposes of issued
material.

### Replacement task

Replacement work:

- is a new task;
- does not copy the cancelled task's issued holdings;
- snapshots current configuration according to the replacement task type;
- starts from current room holdings and requires a new inspection;
- remains pending if another task is already in progress in the room.

If another pending or in-progress task remains open, cancelling one task does
not cancel or replace the other task.

### Administrator readiness verification

An administrator may cancel and explicitly verify the room as ready with a
reason. This is a separate audited decision. It is rejected if another open
housekeeping task remains for the room.

## 13. Check-in and room-readiness interaction

Check-in evaluates the room separately from the task screen. A room with any
pending or in-progress housekeeping task is blocked with a not-clean blocker.

The following do not automatically make a room clean:

- changing a room standard;
- adding a room addition;
- creating a task;
- previewing a start or completion;
- recording an inspection;
- moving material to laundry;
- cancelling a task without replacement or readiness verification.

The following can clear the housekeeping work condition:

- all open tasks are completed; or
- an administrator performs the explicit readiness verification path allowed
  by the cancellation workflow.

Existing occupancy, room status, reservation settlement, rental return, and
other check-in gates still apply independently.

## 14. Automatic and manual workflow summary

| Workflow | Trigger | Automatic actions | User confirmation |
| --- | --- | --- | --- |
| Checkout | Reservation checkout | Create one task per occupied room; snapshot requirements | None for task creation; staff later operates each task |
| Manual task | Staff creates task | Resolve templates and save snapshot | User chooses room, type, priority, notes, and additions |
| Start preview | Staff opens preview | Read current stock and calculate deficits | User reviews preview and inspection |
| Start | Staff submits valid inspection | Issue saved requirements atomically; save inspection; set in progress | User confirms start |
| Additional issue | Staff posts movement | Create holding and link it to active task room | User selects materials, quantities, and destination |
| Completion preview | Staff opens preview | Read positive task holdings | User reviews all outstanding holdings |
| Completion | Staff submits dispositions | Settle holdings; reconcile room target; complete task if all succeeds | User chooses disposition for every holding |
| Processing return | Laundry/maintenance finishes item | None until a movement is posted | User chooses stock or room destination |
| Cancellation | Authorized user cancels | Settle issued holdings; create replacement or record readiness verification | User provides reason and dispositions where needed |
| Stock-in | Inventory staff receives material | Increase available stock and create an append-only movement | User enters received quantities and provenance |

## 15. Edge-case behavior matrix

| Situation | System response |
| --- | --- |
| Checkout has multiple rooms | Create one independent checkout task per occupied room |
| Checkout is retried | Prevent duplicate checkout task for the same reservation-room identity |
| Room already has pending work | Stack the new pending task; do not reuse the existing task |
| Two users start tasks in one room | One succeeds; the other receives a conflict because only one can be in progress |
| Start has one shortage | Return all shortages; commit no issue, holding, inspection, or status change |
| Material is inactive | Reject new configuration or issue; retain historical readability |
| Unit code is unknown | Reject material/configuration input; units are selected from the catalog |
| Unit conversion is needed | Reject/require a correctly configured material; no automatic conversion exists |
| Duplicate material lines | Reject the request or merge only during the defined snapshot-merge step; movement lines remain unique |
| Quantity has more than three decimals | Reject it |
| Room inspection is incomplete | Keep task pending and require one complete line per room target |
| Missing/damaged room item is reported | Save inspection facts; do not silently dispose or adjust stock |
| Manual material is issued to an active task | Create a task-linked holding; completion must settle it |
| Material is issued to completed/cancelled task | Reject the new issue |
| Task holding is partially returned | Keep task open; completion requires the remaining positive quantity to be settled |
| Holding is kept in room | Detach task association and leave room stock unchanged |
| Reusable item goes to laundry/maintenance | Reduce room holding, create unassigned processing holding, preserve task history |
| Consumable is sent to laundry/maintenance | Reject the movement |
| Reusable item is consumed | Reject the movement |
| Disposal has no reason | Reject the movement/disposition |
| User lacks adjustment permission | Reject disposal/adjustment; request authorized resolution |
| Completion has a central-stock shortage for reconciliation | Roll back settlements and leave task in progress |
| Completion request is retried | Replay the same operation without duplicating movements |
| Operation key is reused with different intent | Reject with a conflict |
| Preview version is stale | Reject with stale-version conflict; refresh task and preview |
| Template changes after task creation | Existing task keeps its saved snapshot; future tasks use the new template |
| Room standard changes after task creation | Existing task keeps its saved target; future tasks use the new standard |
| Room addition changes after task creation | Existing task keeps its saved target; future tasks use the new addition |
| Room type changes | Preserve physical holdings and show target differences; do not rewrite historical tasks |
| Task is cancelled with issued holdings | Require full dispositions before cancellation commits |
| Last cleaning task is cancelled | Create replacement work unless admin verifies readiness |
| Another task remains open after cancellation | Do not cancel it; replacement remains pending or readiness verification is rejected |
| A processing item is lost | Use authorized adjustment/disposal with a reason; never delete the holding |
| A room has excess usable contents | Show excess; do not automatically dispose or return it |
| A physical count is not recorded as stock | Do not treat it as available inventory until an authorized movement records it |

## 16. Route map for navigation

All paths are relative to `/api/v1`.

| Area | Routes |
| --- | --- |
| Units | `GET/POST /housekeeping/material-units`, `GET/PATCH /housekeeping/material-units/:id` |
| Materials | `GET/POST /housekeeping/materials`, `GET/PATCH /housekeeping/materials/:id` |
| Task types | `GET/POST /housekeeping/task-types`, `GET/PATCH /housekeeping/task-types/:id` |
| Task-type supplies | `GET/PUT /housekeeping/task-types/:id/materials` |
| Room-type standards | `GET/PUT /accommodation-types/:id/material-standards` |
| Room additions | `GET/PUT /accommodation-units/:id/material-additions` |
| Room/task additions | `GET/PUT /accommodation-units/:id/task-material-additions` |
| Room inventory | `GET /housekeeping/rooms/:id/inventory` |
| Tasks | `GET /housekeeping/tasks`, `GET /housekeeping/tasks/:id`, `POST /housekeeping/tasks` |
| Task requirements | `PUT /housekeeping/tasks/:id/materials`, `PATCH /housekeeping/tasks/:id/requirements` |
| Task preview | `POST /housekeeping/tasks/:id/start-preview`, `POST /housekeeping/tasks/:id/completion-preview` |
| Task actions | `POST /housekeeping/tasks/:id/claim`, `PATCH /housekeeping/tasks/:id/assignee`, `POST /housekeeping/tasks/:id/start`, `POST /housekeeping/tasks/:id/complete`, `POST /housekeeping/tasks/:id/cancel` |
| Current holdings | `GET /housekeeping/material-holdings` |
| Movement history | `GET /housekeeping/material-movements`, `GET /housekeeping/material-movements/:id` |
| Movement actions | `POST /housekeeping/material-movements/stock-in`, `/issue`, `/return`, `/consume`, `/transfer`, `/dispose`, `/adjustment` |

The frontend should use the response returned by each mutation as the
authoritative task or movement state, then refresh related room and holdings
queries. It should not synthesize final balances or task status locally.

## 17. Transaction and locking rules

The database is the final concurrency authority. Operations use transactions,
database constraints, advisory locks, row locks, idempotency keys, and version
checks.

The normal lock order is:

1. global identity/staff locks when applicable;
2. physical rooms in sorted order;
3. housekeeping tasks in sorted order;
4. materials in sorted order;
5. source holdings in sorted order;
6. movement, disposition, audit, and operation records in the same transaction.

This protects against:

- two tasks starting in the same room;
- completion racing with a generic room movement;
- issuing more than the available material balance;
- settling the same holding twice;
- duplicate retries creating duplicate movement records.

## 18. Review decisions and possible changes

The following are the current decisions that should be confirmed before the
frontend is built:

- Should completion-time room-target replenishment remain automatic, or should
  a staff/admin confirmation be required before the final issue?
- Should manual additional issue remain allowed while a task is `PENDING`, or
  should it be allowed only after the task is `IN_PROGRESS`?
- Should a processing return normally go to central stock first, or should the
  system support a direct return to a specific room with a new task?
- Should room additions remain additive only, or should a future override model
  support lower-than-standard room quantities?
- Should replacement tasks always preserve the original task type, or should a
  supervisor choose a replacement type?
- Should the board show all stacked pending tasks at once or prioritize the
  oldest/highest-priority task visually?
- Should the system eventually add scheduled/recurring cleaning, or remain
  event-driven and manual for non-checkout work?
- Should missing/damaged inspection facts later trigger a separate maintenance,
  purchasing, or guest-charge workflow?

Until changed, the backend follows the rules in this document and the current
frontend integration guide.
