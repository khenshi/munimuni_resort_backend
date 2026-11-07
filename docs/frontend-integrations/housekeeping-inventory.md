# Housekeeping and inventory frontend integration guide

**Status:** Current frontend contract

This guide is the source of truth for the unified housekeeping and material
inventory workflow. All paths below are relative to `/api/v1`.

The backend exposes two related concepts:

- A **task source** explains how work entered the system: `CHECKOUT` or
  `MANUAL`.
- A **task type** explains what the work is and which materials are issued when
  it starts: for example `POST_CHECKOUT`, `ROUTINE_CLEANING`, `DEEP_CLEANING`,
  or `GENERAL`.

Keep both fields in the frontend. Source is not a replacement for task type.

## 1. Request conventions

Every protected request requires:

```http
Authorization: Bearer <short-lived-access-token>
Content-Type: application/json
```

Use the existing auth/refresh flow for access-token renewal. Do not put access
tokens in long-term browser storage. UUIDs are strings. Timestamps are ISO
8601 strings. Quantities and balances are decimal strings, never JavaScript
numbers.

The normal list response is:

```ts
type Page<T> = {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};
```

Use the API response after every mutation as the authoritative state. Do not
calculate stock balances or task status locally as the final value.

For `start`, `complete`, and `cancel`, generate one UUID `operationKey` per
logical user action and retry the same key with the same request body if the
network result is unknown. The backend replays a committed operation without
creating another movement. Reusing a key for a different task, action, actor,
or request body returns `409`.

Task responses and action previews include a positive integer `version`. Send
the latest task or preview version as `expectedVersion` when starting,
completing, or cancelling. If the task changed after the preview, the backend
returns `409` with `code=HOUSEKEEPING_TASK_STALE_VERSION`; refresh the task and
preview, then ask the user to confirm the action again. Always reuse the same
`operationKey` and request body when retrying an uncertain request.

## 2. Permissions

The API checks permissions on every route. The frontend should hide actions the
current user cannot perform, but must still handle `403` responses.

| Permission                        | Frontend capability                                                                 |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| `housekeeping:read`               | View tasks, task types, units, room standards, and room additions                   |
| `housekeeping:create`             | Create manual tasks                                                                 |
| `housekeeping:update`             | Claim, start, and complete tasks                                                    |
| `housekeeping:assign`             | List assignees and assign/reassign tasks                                            |
| `housekeeping:cancel`             | Cancel open tasks                                                                   |
| `housekeeping:configure`          | Create/update units, task types, task templates, room standards, and room additions |
| `housekeeping-inventory:read`     | View materials, holdings, and movements                                             |
| `housekeeping-inventory:manage`   | Create/update materials                                                             |
| `housekeeping-inventory:stock-in` | Record stock received                                                               |
| `housekeeping-inventory:issue`    | Issue, transfer, or consume materials                                               |
| `housekeeping-inventory:return`   | Return materials to stock                                                           |
| `housekeeping-inventory:adjust`   | Adjust stock or dispose of materials                                                |

Administrators can configure the housekeeping catalog. Managers can operate
and manage inventory but do not receive `housekeeping:configure` by default.
Housekeeping staff can operate assigned tasks and issue/return inventory.
Front desk staff can read and create tasks, including the checkout-generated
workflow, but do not operate or configure them by default.

## 3. Material units

Units are catalog records. A material always references one unit through
`unitId`; there is no free-form unit field on material create/update requests.
Use this catalog to populate every material-unit dropdown. Display `code` and,
when present, `symbol`.

### Routes

| Method  | Path                               | Permission               |
| ------- | ---------------------------------- | ------------------------ |
| `GET`   | `/housekeeping/material-units`     | `housekeeping:read`      |
| `GET`   | `/housekeeping/material-units/:id` | `housekeeping:read`      |
| `POST`  | `/housekeeping/material-units`     | `housekeeping:configure` |
| `PATCH` | `/housekeeping/material-units/:id` | `housekeeping:configure` |

List query parameters:

```text
search=<text>&isActive=true|false&page=1&limit=20
```

Create:

```json
{
  "code": "PILLOW",
  "symbol": "pc"
}
```

Update cannot change `code`:

```json
{
  "symbol": "pc",
  "isActive": true
}
```

The response is:

```json
{
  "id": "d1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4",
  "code": "PIECE",
  "symbol": "pc",
  "isActive": true,
  "createdAt": "2026-10-31T04:00:00.000Z",
  "updatedAt": "2026-10-31T04:00:00.000Z"
}
```

The initial seeded units are `PIECE`, `SET`, `PAIR`, `BOTTLE`, `BOX`, `PACK`,
`BAG`, `ROLL`, `LITER`, and `KILOGRAM`. Administrators may add more. Units are
deactivated rather than deleted, and inactive units cannot be assigned to new
or updated materials.

## 4. Materials

### Routes

| Method  | Path                          | Permission                      |
| ------- | ----------------------------- | ------------------------------- |
| `GET`   | `/housekeeping/materials`     | `housekeeping-inventory:read`   |
| `GET`   | `/housekeeping/materials/:id` | `housekeeping-inventory:read`   |
| `POST`  | `/housekeeping/materials`     | `housekeeping-inventory:manage` |
| `PATCH` | `/housekeeping/materials/:id` | `housekeeping-inventory:manage` |

List query parameters:

```text
search=<sku-or-name>
kind=CONSUMABLE|REUSABLE
status=ACTIVE|INACTIVE
stockState=IN_STOCK|LOW_STOCK|OUT_OF_STOCK
page=1&limit=20
```

Create:

```json
{
  "sku": "TOWEL-BATH",
  "name": "Bath towel",
  "description": "Standard bath towel",
  "kind": "REUSABLE",
  "unitId": "d1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4",
  "lowStockThreshold": "10"
}
```

Update accepts any non-empty subset of `name`, `description`, `unitId`,
`lowStockThreshold`, and `status`:

```json
{
  "name": "Bath towel",
  "description": null,
  "unitId": "d1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4",
  "lowStockThreshold": "12",
  "status": "ACTIVE"
}
```

Material responses include the configured unit and live stock state. A material
unit cannot be changed after movement history or configuration references exist.
A material cannot be deactivated while it has available or in-use stock. These
conditions return `409`.

## 5. Task types and material templates

Task types are database records, not frontend hard-coded behavior. The backend
seeds the initial types and administrators can create additional types.

### Routes

| Method  | Path                                     | Permission               |
| ------- | ---------------------------------------- | ------------------------ |
| `GET`   | `/housekeeping/task-types`               | `housekeeping:read`      |
| `GET`   | `/housekeeping/task-types/:id`           | `housekeeping:read`      |
| `POST`  | `/housekeeping/task-types`               | `housekeeping:configure` |
| `PATCH` | `/housekeeping/task-types/:id`           | `housekeeping:configure` |
| `PUT`   | `/housekeeping/task-types/:id/materials` | `housekeeping:configure` |

List query parameters:

```text
isActive=true|false&page=1&limit=20
```

Create:

```json
{
  "code": "LINEN_RESET",
  "name": "Linen Reset",
  "description": "Replace and verify room linen",
  "defaultPriority": "NORMAL",
  "includeRoomMaterials": true
}
```

The code is immutable. Updates may change `name`, `description`,
`defaultPriority`, `includeRoomMaterials`, and `isActive`. The seeded
`POST_CHECKOUT` type cannot be deactivated. The seeded `POST_CHECKOUT`,
`ROUTINE_CLEANING`, and `DEEP_CLEANING` types include room standards and room
additions; `GENERAL` does not.

Replace the complete material template with:

```json
{
  "materials": [
    {
      "materialId": "0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b",
      "quantity": "4"
    },
    {
      "materialId": "3d00fd8c-27fa-4435-bcc9-c5d635beb319",
      "quantity": "2"
    }
  ]
}
```

`PUT` replaces the entire template. An empty array means that the task type
issues no materials. Quantities are positive decimal strings, and each material
can appear only once. Template changes affect tasks created afterward and do
not rewrite existing task snapshots.

## 6. Room type standards and room-specific additions

Use room type standards for the normal contents of every room in a type, such
as four pillows and two blankets. Use room additions for extra requirements on
one physical room. Additions are additive; they do not override the room type
standard.

These records are configuration and inspection data. Saving them does not move
stock, issue materials, or automatically replenish a room.

### Routes

| Method | Path                                          | Permission               |
| ------ | --------------------------------------------- | ------------------------ |
| `GET`  | `/accommodation-types/:id/material-standards` | `housekeeping:read`      |
| `PUT`  | `/accommodation-types/:id/material-standards` | `housekeeping:configure` |
| `GET`  | `/accommodation-units/:id/material-additions` | `housekeeping:read`      |
| `PUT`  | `/accommodation-units/:id/material-additions` | `housekeeping:configure` |
| `GET`  | `/housekeeping/rooms/:id/inventory`           | `housekeeping:read`      |

Both `PUT` endpoints replace the complete list:

```json
{
  "materials": [
    {
      "materialId": "0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b",
      "quantity": "4"
    }
  ]
}
```

The selected material must be active. Submit `{"materials": []}` to remove all
configured items. Do not send duplicate material IDs.

`GET /housekeeping/rooms/:id/inventory` combines the room-type standard,
physical-room additions, and recorded `ROOM` holdings. It returns
`standardQuantity`, `additionQuantity`, `targetQuantity`, `roomQuantity`,
`shortage`, `excess`, and the individual `holdings` for each material. Reading
this route never creates or changes inventory movements.

Example response shape:

```json
{
  "accommodationUnit": {
    "id": "349fcaa2-079b-4ebc-9b5b-38cb50dec8bb",
    "code": "ROOM-101",
    "name": "Room 101",
    "status": "ACTIVE",
    "accommodationType": {
      "id": "e36f6f15-ef1a-4ec1-8f9e-0a5ce9a9b0aa",
      "name": "Deluxe Room"
    }
  },
  "materials": [
    {
      "material": {
        "id": "0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b",
        "sku": "PILLOW-STANDARD",
        "name": "Standard pillow",
        "kind": "REUSABLE",
        "unit": {
          "id": "d1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4",
          "code": "PIECE",
          "symbol": "pc"
        },
        "isActive": true
      },
      "standardQuantity": "4.000",
      "additionQuantity": "0.000",
      "targetQuantity": "4.000",
      "roomQuantity": "3.000",
      "shortage": "1.000",
      "excess": "0",
      "holdings": []
    }
  ]
}
```

## 7. Housekeeping tasks

### Task states and sources

```ts
type TaskSource = 'CHECKOUT' | 'MANUAL';
type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
type Priority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
```

Tasks may stack while they are `PENDING`. The database allows at most one
`IN_PROGRESS` task per room. This means the UI can show a queue but must handle
`409` when two users try to start work for the same room at the same time.

### Routes

| Method  | Path                                         | Permission            |
| ------- | -------------------------------------------- | --------------------- |
| `GET`   | `/housekeeping/tasks`                        | `housekeeping:read`   |
| `GET`   | `/housekeeping/tasks/:id`                    | `housekeeping:read`   |
| `POST`  | `/housekeeping/tasks`                        | `housekeeping:create` |
| `PUT`   | `/housekeeping/tasks/:id/materials`          | `housekeeping:update` |
| `PATCH` | `/housekeeping/tasks/:id/requirements`       | `housekeeping:update` |
| `POST`  | `/housekeeping/tasks/:id/start-preview`      | `housekeeping:update` |
| `POST`  | `/housekeeping/tasks/:id/completion-preview` | `housekeeping:update` |
| `POST`  | `/housekeeping/tasks/:id/claim`              | `housekeeping:update` |
| `PATCH` | `/housekeeping/tasks/:id/assignee`           | `housekeeping:assign` |
| `POST`  | `/housekeeping/tasks/:id/start`              | `housekeeping:update` |
| `POST`  | `/housekeeping/tasks/:id/complete`           | `housekeeping:update` |
| `POST`  | `/housekeeping/tasks/:id/cancel`             | `housekeeping:cancel` |
| `GET`   | `/housekeeping/assignees`                    | `housekeeping:assign` |

Task list query parameters:

```text
status=PENDING|IN_PROGRESS|COMPLETED|CANCELLED
priority=LOW|NORMAL|HIGH|URGENT
source=CHECKOUT|MANUAL
accommodationUnitId=<uuid>
accommodationTypeId=<uuid>
assignedToStaffId=<uuid>
mine=true
unassigned=true
needsReassignment=true
reservationId=<uuid>
taskTypeId=<uuid>
page=1&limit=20
```

`assignedToStaffId`, `mine`, `unassigned`, and `needsReassignment` are
mutually exclusive. Use `source=CHECKOUT` to find automatic turnover work and
`source=MANUAL` for staff-created work.

### Create a manual task

```json
{
  "accommodationUnitId": "349fcaa2-079b-4ebc-9b5b-38cb50dec8bb",
  "taskTypeId": "d0b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d",
  "priority": "HIGH",
  "notes": "Replace damaged linen",
  "additionalMaterials": [
    {
      "materialId": "0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b",
      "quantity": "2"
    }
  ]
}
```

The `taskTypeId` is optional. If omitted, the backend uses the seeded
`GENERAL` task type. Manual task creation is intentionally stackable; a room
does not reject a new pending task merely because another task is open.

`additionalMaterials` is optional. These materials are saved as part of the
task snapshot and are not issued during creation. They are combined with the
task-type template and, when enabled for the task type, room standards and
room additions.

### Replace pending task materials

```http
PUT /housekeeping/tasks/:id/materials
```

The request replaces the complete final material requirement list for a
pending task:

```json
{
  "materials": [
    {
      "materialId": "0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b",
      "quantity": "3"
    },
    {
      "materialId": "3d00fd8c-27fa-4435-bcc9-c5d635beb319",
      "quantity": "1"
    }
  ]
}
```

Send `{"materials": []}` to remove all requirements. Material IDs must be
unique, quantities must be positive decimal strings, and every material must
exist and be active. Only pending tasks may be edited, and the operation uses
the same task-operation checks as starting a task. Editing one task never
changes task-type templates, room standards, or room additions.

This is an explicit final-list override. It removes the task's saved room-target
snapshot, so submitted quantities are treated as task work supplies and are
issued in full when the task starts.

An administrator may amend a pending task after a shortage or approved
exception through `PATCH /housekeeping/tasks/:id/requirements`:

```json
{
  "materials": [],
  "reason": "Approved reduced linen requirement",
  "expectedVersion": 1
}
```

This is audited and increments the task version. It is available only to
administrators and replaces the complete task snapshot. The current request
accepts only a flat material list, so it removes the saved room-target rows;
submitted quantities are then treated as task work supplies and issued in full.
A stale `expectedVersion` is rejected without changing the task. Do not use this
route when the task must retain room-material inspection behavior; wait for stock
or use a future room-target-preserving amendment contract instead.

### Assign, claim, start, and cancel

Assign or unassign as a supervisor:

```json
{ "assignedToStaffId": "bf2af353-2a7a-44d2-8714-926f991c20d1" }
```

Use `{ "assignedToStaffId": null }` to unassign. `POST /:id/claim` has no
body and lets an eligible linked housekeeping employee claim an unassigned
task.

`POST /:id/start` starts a pending task assigned to an eligible employee. Send
an inspection for every saved room-material target:

```json
{
  "inspection": [
    {
      "materialId": "material-id",
      "usableQuantity": "3",
      "missingQuantity": "1",
      "damagedQuantity": "0",
      "note": "One pillow is missing"
    }
  ],
  "operationKey": "d629857b-f83f-4a26-83c4-8da9ca947dc2",
  "expectedVersion": 1
}
```

The three quantities must be non-negative decimal strings and must add up to
the saved room target. A task without room targets sends
`{"inspection":[]}`. The inspection is saved with the task and is an
observation, not an automatic write-off: missing and damaged quantities do
not create disposal or adjustment movements.

Starting a task issues the saved task material snapshot to the task room in
one transaction. For room targets, it issues only the saved target quantity
minus the inspected usable quantity; task work supplies are issued in full.
The backend does not recalculate templates or room configuration at start. If
any required material is short, no inspection, movement, holding, or status
change is committed and the task remains pending.

The task response includes the final snapshot:

```json
{
  "materials": [
    {
      "material": {
        "id": "material-id",
        "sku": "TOWEL-BATH",
        "name": "Bath towel",
        "unit": {
          "id": "unit-id",
          "code": "PIECE",
          "symbol": "pc"
        },
        "isActive": true
      },
      "quantity": "3"
    }
  ]
}
```

Cancel an open task with a required reason:

```json
{
  "operationKey": "c3ab3bd0-b136-45d3-a97d-c25c32cc7469",
  "expectedVersion": 2,
  "reason": "Room taken out of service",
  "dispositions": []
}
```

If an in-progress task has issued material, include one complete disposition
for every outstanding holding. Cancellation settles those holdings atomically.
It never silently returns, consumes, transfers, keeps, or disposes of issued
material.

When the cancelled task is the last open cleaning task for the room, the
backend creates a replacement pending task automatically. The replacement is
new work and must be inspected before starting; it does not reuse the
cancelled task's issued holdings. If another task is still open, no additional
replacement is created.

An administrator may instead verify that the room is ready:

```json
{
  "operationKey": "7df3616b-17ce-453b-8754-405011f62f5e",
  "expectedVersion": 2,
  "reason": "Duplicate task",
  "dispositions": [],
  "verifyRoomReady": true,
  "readinessReason": "Supervisor inspected the room after cancellation"
}
```

Readiness verification is rejected while another task remains open. After
cancellation, refresh the room inventory and task list because the response is
the cancelled task while replacement work, if created, is a separate task.

### Task response

The task response contains:

```ts
type HousekeepingTask = {
  id: string;
  version: number;
  source: 'CHECKOUT' | 'MANUAL';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  taskType: { id: string; code: string; name: string } | null;
  materials: Array<{
    material: {
      id: string;
      sku: string;
      name: string;
      kind: 'CONSUMABLE' | 'REUSABLE';
      unit: { id: string; code: string; symbol: string | null };
      isActive: boolean;
    };
    quantity: string;
  }>;
  roomMaterialTargets: Array<{
    materialId: string;
    quantity: string;
  }>;
  roomInspections: Array<{
    materialId: string;
    usableQuantity: string;
    missingQuantity: string;
    damagedQuantity: string;
    note: string | null;
    createdByUserId: string;
    createdAt: string;
  }>;
  dispositions: TaskDisposition[];
  notes: string | null;
  cancellationReason: string | null;
  accommodationUnit: AccommodationUnitSummary;
  reservation: { id: string; bookingReference: string; status: string } | null;
  assignedTo: HousekeepingStaffSummary | null;
  needsReassignment: boolean;
  createdBy: UserSummary;
  startedAt: string | null;
  startedBy: UserSummary | null;
  completedAt: string | null;
  completedBy: UserSummary | null;
  cancelledAt: string | null;
  cancelledBy: UserSummary | null;
  createdAt: string;
  updatedAt: string;
};
```

### Start and completion previews

Use `POST /housekeeping/tasks/:id/start-preview` before showing the start
confirmation. The response reads the saved task snapshot and current stock; it
does not recalculate templates or create movements.

For materials captured from room standards or room additions, preview
`issueQuantity` is advisory and uses the current `ROOM` holding quantity. The
start request replaces that estimate with the staff-confirmed
`usableQuantity` from its inspection payload.

```ts
type PreviewMaterial = {
  id: string;
  sku: string;
  name: string;
  kind: 'CONSUMABLE' | 'REUSABLE';
  unit: { id: string; code: string; symbol: string | null };
  isActive: boolean;
};

type RoomHolding = {
  id: string;
  material: PreviewMaterial;
  quantity: string;
  location: 'ROOM' | 'LAUNDRY' | 'MAINTENANCE' | 'GENERAL_USE';
  accommodationUnitId: string | null;
  housekeepingTaskId: string | null;
};

type StartPreview = {
  taskId: string;
  version: number;
  status: HousekeepingTask['status'];
  canStart: boolean;
  requiresInspection: boolean;
  blockers: Array<{ code: string; message: string }>;
  materials: Array<{
    material: PreviewMaterial;
    required: string;
    available: string;
    shortage: string;
    issueQuantity: string;
  }>;
  roomTargets: Array<{
    materialId: string;
    targetQuantity: string;
    currentRoomQuantity: string;
  }>;
  roomHoldings: RoomHolding[];
};

type CompletionPreview = {
  taskId: string;
  version: number;
  status: HousekeepingTask['status'];
  canComplete: boolean;
  blockers: Array<{ code: string; message: string }>;
  outstandingHoldings: RoomHolding[];
};
```

Use `POST /housekeeping/tasks/:id/completion-preview` to load outstanding
holdings before opening the disposition dialog. It is read-only and returns
the holdings that must be fully accounted for before completion.

## 8. Checkout workflow

When a reservation checks out, the backend creates one `CHECKOUT` task for
each distinct assigned room. A multi-room checkout therefore produces
multiple tasks, one per room. Retrying the same checkout does not duplicate a
task for the same reservation and room.

Checkout task creation does not issue inventory. The normal sequence is:

1. Checkout creates one `POST_CHECKOUT` task per room.
2. The task stores a snapshot composed from the task type, applicable room
   standard/addition templates, and task-specific additions.
3. Staff assigns or claims each task.
4. Staff starts each task.
5. The saved snapshot is issued atomically to that task's room.
6. Staff cleans and records a disposition for every outstanding issued holding.
7. The task is completed only after all holdings are settled.

An accommodation unit exposes its current open housekeeping state through the
existing accommodation-unit response. `housekeepingStatus` is `CLEAN`,
`DIRTY`, or `CLEANING`; `housekeepingTask` identifies the first open task
returned for that room. The stay-readiness/check-in evaluation blocks a room
with any `PENDING` or `IN_PROGRESS` task using the `UNIT_NOT_CLEAN` blocker.

## 9. Completion and inventory dispositions

Complete an in-progress task with:

```json
{
  "operationKey": "a397bdf8-32ec-4d98-a6a8-48d93564934c",
  "expectedVersion": 2,
  "dispositions": [
    {
      "sourceHoldingId": "b9f29b69-551a-4822-8838-ea1c31dfdd25",
      "type": "RETURN_TO_STOCK",
      "quantity": "2"
    },
    {
      "sourceHoldingId": "c9f29b69-551a-4822-8838-ea1c31dfdd26",
      "type": "KEEP_IN_ROOM",
      "quantity": "4"
    }
  ]
}
```

Supported disposition types:

| Type              | Effect                                                                           |
| ----------------- | -------------------------------------------------------------------------------- |
| `CONSUME`         | Removes a consumable quantity from the task holding and inventory in-use balance |
| `RETURN_TO_STOCK` | Returns unused material to available stock                                       |
| `KEEP_IN_ROOM`    | Detaches the holding from the task and leaves it in that room                    |
| `TRANSFER`        | Moves reusable material to `LAUNDRY` or `MAINTENANCE`                            |
| `DISPOSE`         | Removes material from the holding; requires a reason                             |

The frontend must show every outstanding task holding and require exactly one
full-quantity disposition for each. A holding cannot be split across multiple
disposition entries, left in an issue state, or completed with only a partial
quantity. `KEEP_IN_ROOM` is valid only for a holding already in the task's
room. `CONSUME` is valid only for consumables, and `TRANSFER` is valid only
for reusable materials.

The completion request and all resulting inventory movements are transactional.
If one disposition fails, the task remains in progress and earlier
dispositions from that request are rolled back.

## 10. Inventory movements

### Routes

| Method | Path                                          | Permission                        | Required type                       |
| ------ | --------------------------------------------- | --------------------------------- | ----------------------------------- |
| `GET`  | `/housekeeping/material-movements`            | `housekeeping-inventory:read`     | —                                   |
| `GET`  | `/housekeeping/material-movements/:id`        | `housekeeping-inventory:read`     | —                                   |
| `GET`  | `/housekeeping/material-holdings`             | `housekeeping-inventory:read`     | —                                   |
| `POST` | `/housekeeping/material-movements/stock-in`   | `housekeeping-inventory:stock-in` | `STOCK_IN`                          |
| `POST` | `/housekeeping/material-movements/issue`      | `housekeeping-inventory:issue`    | `ISSUE`                             |
| `POST` | `/housekeeping/material-movements/return`     | `housekeeping-inventory:return`   | `RETURN_TO_STOCK`                   |
| `POST` | `/housekeeping/material-movements/consume`    | `housekeeping-inventory:issue`    | `CONSUME`                           |
| `POST` | `/housekeeping/material-movements/transfer`   | `housekeeping-inventory:issue`    | `TRANSFER`                          |
| `POST` | `/housekeeping/material-movements/dispose`    | `housekeeping-inventory:adjust`   | `DISPOSE`                           |
| `POST` | `/housekeeping/material-movements/adjustment` | `housekeeping-inventory:adjust`   | `ADJUSTMENT_IN` or `ADJUSTMENT_OUT` |

Movement list filters:

```text
type=STOCK_IN|ISSUE|TRANSFER|CONSUME|DISPOSE|RETURN_TO_STOCK|ADJUSTMENT_IN|ADJUSTMENT_OUT
materialId=<uuid>
sourceHoldingId=<uuid>
location=ROOM|LAUNDRY|MAINTENANCE|GENERAL_USE
accommodationUnitId=<uuid>
housekeepingTaskId=<uuid>
createdByUserId=<uuid>
createdByName=<name>
from=<ISO timestamp>&to=<ISO timestamp>
page=1&limit=20
```

`createdByName` is a case-insensitive creator search. The backend splits the
trimmed value into whitespace-separated words, and every word must match either
the creator's first name or last name. For example, `Juan`, `Dela Cruz`, and
`Juan Dela Cruz` are supported. `createdByUserId` remains available
temporarily, but new frontend searches should use `createdByName`.

Example:

```text
GET /housekeeping/material-movements?housekeepingTaskId=<taskId>&createdByName=Juan%20Dela%20Cruz
```

Every movement request contains a new UUID `idempotencyKey`:

```json
{
  "type": "STOCK_IN",
  "idempotencyKey": "bbbf7cf7-08b9-4136-8b2a-26c3db755d95",
  "reference": "Supplier delivery 2026-10-31",
  "reason": null,
  "lines": [
    {
      "materialId": "0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b",
      "quantity": "24"
    }
  ]
}
```

Use the same key when retrying the exact same request. The backend returns the
original movement for an exact retry. Reusing a key with different details is a
`409` conflict. Generate a new key for a genuinely new operation.

### Movement body rules

- `STOCK_IN`: lines only; no destination or source holding.
- `ISSUE`: requires `destination`. A room destination requires
  `accommodationUnitId`, unless `housekeepingTaskId` is supplied, in which
  case the room is taken from the task. A task and explicit room must match.
- `RETURN_TO_STOCK`, `CONSUME`, and `DISPOSE`: every line requires a
  `sourceHoldingId`; no destination is allowed. Disposal requires `reason`.
- `TRANSFER`: every line requires a source holding and a destination. Only
  reusable materials can be transferred. Destinations are `ROOM`, `LAUNDRY`,
  `MAINTENANCE`, or `GENERAL_USE`; consumables cannot go to laundry or
  maintenance.
- `ADJUSTMENT_IN` and `ADJUSTMENT_OUT`: no source or destination; `reason` is
  required.

Example issue to a task room:

```json
{
  "type": "ISSUE",
  "idempotencyKey": "c4b3a4b7-f1f5-4f77-8e51-5f1e6d2b7d25",
  "housekeepingTaskId": "a6b4b1c3-1ebf-4f5f-9d4c-018d6dcfef6a",
  "destination": { "location": "ROOM" },
  "lines": [
    {
      "materialId": "0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b",
      "quantity": "4"
    }
  ]
}
```

Movement responses contain immutable before/after balances and source or
destination holdings. Material summaries in movement lines include the unit
object, so movement screens do not need to join against a free-form unit value.

## 11. Finding task and processing holdings

Use the paginated holdings read model for task completion and processing work:

```text
GET /housekeeping/material-holdings?housekeepingTaskId=<taskId>&page=1&limit=100
GET /housekeeping/material-holdings?location=LAUNDRY&page=1&limit=100
GET /housekeeping/material-holdings?location=MAINTENANCE&materialId=<materialId>
```

The endpoint returns only positive holdings and supports `materialId`,
`location`, `accommodationUnitId`, `housekeepingTaskId`, `page`, and `limit`.
Each record includes the material/unit, room, origin movement, and task summary
when the holding is task-linked. For the completion dialog, submit one full
disposition for every holding returned for the task.

Processing transfers to `LAUNDRY` or `MAINTENANCE` intentionally detach the
new holding from the source task. The movement and disposition still retain
the task link for history. A later return can issue or transfer the material
back to a room and may be linked to a new task.

For audit/history screens, load
`GET /housekeeping/material-movements?housekeepingTaskId=<taskId>`. This
returns the automatic issue and the later return, consume, transfer, or
disposal movements associated with the task.

The general material list remains useful for catalog and balance screens, but
the holdings endpoint should be preferred for task and processing queues.

## 12. Recommended frontend screens and flow

### Admin configuration

1. Load active material units and materials.
2. Create any additional units needed by the resort.
3. Create or update task types.
4. Replace each task type's material template.
5. Configure room type standards.
6. Configure room-specific additions.

Each selection should use IDs from the API response. If an item becomes
inactive while a form is open, preserve it for display but prevent a new save
until the user selects an active replacement.

### Housekeeping task board

1. Load pending and in-progress tasks, grouped by room.
2. Show source, task type, priority, assignee, room, reservation, and
   `needsReassignment`.
3. Let staff claim unassigned work or let supervisors assign it.
4. Start only after the task is assigned.
5. On successful start, refresh the task and inventory state.
6. On complete, open the disposition dialog for every task holding.
7. Refresh the room, task, and movement views after completion.

Use `GET /housekeeping/assignees` for supervisor assignment options. Display
availability warnings and do not present an ineligible employee as a normal
assignment choice.

### Inventory screens

Separate catalog management from movement entry. The catalog screen manages
units and materials; the stock screen records stock-in, issue, return,
transfer, consumption, disposal, and adjustments. For normal task work, the
task start action issues the saved task materials automatically, so the staff
member should not issue those same materials manually a second time.

## 13. Error handling and edge cases

Use the backend error status and message to keep the UI state safe:

- `400`: request shape or movement-rule error. Keep the form open and show the
  field or rule error.
- `401`: refresh/re-authenticate using the existing auth flow.
- `403`: the user lacks the required permission or management scope.
- `404`: a referenced room, task, material, unit, or holding no longer exists.
- `409`: current state changed, stock is insufficient, a unit/material is
  inactive, an idempotency key was reused with different details, or another
  task is already in progress for the room. Refresh the affected records.
- `HOUSEKEEPING_TASK_STALE_VERSION`: the submitted `expectedVersion` is older
  than the task. Refresh the task and relevant preview before retrying.
- `HOUSEKEEPING_TASK_ROOM_INSPECTION_REQUIRED`: send one inspection line for
  every `roomMaterialTargets` entry before starting.
- Operation-key conflicts: keep the original key/body pair together; do not
  silently generate a new key when retrying an uncertain request.

When a task cannot start because stock is insufficient, the response uses
`code=HOUSEKEEPING_TASK_MATERIAL_SHORTAGE` and includes every shortage:

```json
{
  "statusCode": 409,
  "code": "HOUSEKEEPING_TASK_MATERIAL_SHORTAGE",
  "message": "The task cannot start because some required materials are insufficient.",
  "shortages": [
    {
      "materialId": "material-id",
      "sku": "TOWEL-BATH",
      "name": "Bath towel",
      "required": "3",
      "available": "1",
      "shortage": "2",
      "unit": { "code": "PIECE", "symbol": "pc" }
    }
  ]
}
```

The task remains pending and no movement, holding, or balance update is
committed.

The frontend may show a shortage dialog with the material, required quantity,
available quantity, shortage quantity, and configured unit. The dialog should
offer these actions:

1. Add or receive stock, then refresh `start-preview` and retry.
2. Amend the complete pending requirement list when an authorized user has an
   approved requirement change.
3. Close the dialog and leave the task pending.

Do not issue only the available quantity. Starting is atomic and never performs
a partial issue. If the frontend edits requirements, it must submit the full
final list, not only the shortage lines. The current replacement routes also
remove room-target inspection rows, so the UI must warn administrators before
using them on a room-inspection task.

Important cases to handle:

- Multiple rooms in one checkout produce multiple checkout tasks.
- Retried checkout does not duplicate the same reservation-room task.
- Manual pending tasks can stack, but only one task per room can be in
  progress.
- A task start shortage produces no partial issue; the task stays pending.
- A room-target task cannot start without a complete inspection. The usable
  quantity controls replenishment; missing and damaged quantities remain
  recorded inspection facts and are not silently disposed of.
- A task cannot complete while any issued holding is unsettled.
- `KEEP_IN_ROOM` leaves stock in the room and removes the task association; it
  is not a return to central stock.
- Cancelling an in-progress task requires complete dispositions for its issued
  holdings and settles them atomically.
- A room standard or room addition does not create stock by itself. Task
  start issues a saved room-target deficit after inspection, and task
  completion reconciles any remaining room-target deficit atomically before
  marking the task complete. If central stock is insufficient, completion
  remains in progress and no partial replenishment is committed.
- There is no unit conversion. A quantity of `2` means two units of that
  material's configured unit.
- Do not optimistically mark a room clean after a failed mutation. Refresh the
  task and accommodation-unit response.

## 14. Current non-goals and contract boundaries

The current API does not provide:

- a task-material amendment endpoint for non-pending tasks;
- a room-target-preserving amendment endpoint for pending tasks; the current
  flat material replacement intentionally removes saved room-target rows;
- automatic re-resolution of task templates after the task snapshot is created.

Build the frontend around the routes in this document. Do not invent client
routes or treat room standards as if they already issue or reconcile stock.

## 15. Integration checklist

- [ ] Use `/api/v1` plus the deployed API origin.
- [ ] Send the bearer access token and use the existing refresh flow.
- [ ] Populate material-unit dropdowns from `/housekeeping/material-units`.
- [ ] Send `unitId` when creating or changing a material.
- [ ] Render `material.unit` in material, template, room-standard, and movement views.
- [ ] Keep task `source` and `taskType` as separate fields.
- [ ] Treat task lists as queues: pending tasks may stack, but start conflicts are possible.
- [ ] For tasks with `roomMaterialTargets`, collect one complete inspection line per target before start.
- [ ] Generate and persist one `operationKey` for each start, complete, and cancel action.
- [ ] Send the latest task/preview `version` as `expectedVersion` for start, complete, and cancel.
- [ ] Generate a UUID idempotency key for each new movement.
- [ ] Refresh after task start, completion, cancellation, and every movement.
- [ ] Require one full disposition for every outstanding task holding before completion.
- [ ] Handle inactive records, shortages, `403`, `404`, and `409` explicitly.
- [ ] Verify the deployed Swagger document at `/api/v1/docs` or `/api/v1/docs-json` before release.
