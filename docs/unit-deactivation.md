# Booking-safe physical unit deactivation

Implemented on the existing `feature/booking-safe-unit-deactivation` branch. No
schema changes or migrations. This is a backend-only contract; the staff and
guest frontends have not been changed.

## API

| Operation | Route | Required permissions (all) |
| --- | --- | --- |
| Read-only impact preview | `GET /api/v1/accommodation-units/:id/deactivation-preview` | `accommodations:read`, `reservations:read` |
| Atomic confirmation | `POST /api/v1/accommodation-units/:id/deactivate` | `accommodations:update`, `reservations:assign` |

Authorization follows the existing accommodation read/update permissions.
Preview retains reservation-read authority because it exposes booking references,
dates and statuses. Confirmation retains the existing reservation-assignment
authority because it can move booked units and held inventory. No payment
permission is required, including when moving a valid payment-request hold:
only its physical-unit assignment changes. Payment proof, request review,
approval/rejection, status, amounts and refunds remain behind their existing
payment permissions. Default Admin permissions already cover these inventory
operations; no role grants, new permissions or migrations are needed.

Preview is non-binding. It neither expires bookings nor reserves replacement
units. It uses a consistent read transaction and returns one jointly compatible
suggested plan. Each affected assignment has a suggested replacement or a
blocker. Administrators may approve that plan or submit another same-type unit;
confirmation always checks the entire submitted plan again.

Example preview (a real response has a 64-character hexadecimal token):

```json
{
  "unit": {
    "id": "00000000-0000-4000-8000-000000000001",
    "code": "D-01",
    "name": "Deluxe Room 1",
    "status": "ACTIVE",
    "accommodationTypeId": "00000000-0000-4000-8000-000000000003"
  },
  "previewToken": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "hasCheckedInOccupant": false,
  "affectedReservations": [{
    "assignmentId": "00000000-0000-4000-8000-000000000004",
    "kind": "RESERVATION",
    "reservationId": "00000000-0000-4000-8000-000000000005",
    "bookingReference": "MUNI-EXAMPLE",
    "paymentRequestId": null,
    "paymentRequestReference": null,
    "status": "CONFIRMED",
    "startDate": "2026-11-01",
    "endDate": "2026-11-03",
    "requiredCapacity": 4,
    "suggestedReplacement": {
      "id": "00000000-0000-4000-8000-000000000002",
      "code": "D-02",
      "name": "Deluxe Room 2"
    },
    "blocker": null
  }],
  "validPaymentRequestHolds": [],
  "unresolvedAssignmentIds": [],
  "catalogBlocker": null,
  "canDeactivate": true
}
```

Payment holds use the same impact fields with `kind: PAYMENT_REQUEST`, a
payment-request ID/reference and null reservation ID/booking reference. Any
inconsistent blocking record is exposed with `INVALID_ASSIGNMENT` and must be
resolved through the existing workflow before confirmation.

Example confirmation request:

```json
{
  "previewToken": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "replacements": [{
    "assignmentId": "00000000-0000-4000-8000-000000000004",
    "replacementUnitId": "00000000-0000-4000-8000-000000000002"
  }]
}
```

Example confirmation response (`200`):

```json
{
  "unitId": "00000000-0000-4000-8000-000000000001",
  "status": "INACTIVE",
  "replacements": [{
    "assignmentId": "00000000-0000-4000-8000-000000000004",
    "originalUnitId": "00000000-0000-4000-8000-000000000001",
    "replacementUnitId": "00000000-0000-4000-8000-000000000002",
    "bookingReference": "MUNI-EXAMPLE",
    "paymentRequestReference": null
  }]
}
```

For an unused unit, preview returns empty impact arrays and confirmation accepts
`replacements: []`. Existing active-type and active-package minimum unit counts
still apply, including when there are no affected reservations.

## Validation and concurrency

- A replacement must be active, have the original accommodation type and meet
  the saved requirement capacity. Capacity belongs to the accommodation type;
  physical units do not have a separate capacity column.
- Shared blocking-range predicates and overdue physical occupancy checks are
  reused across booking, manual reassignment and this workflow. Existing
  exclusion and uniqueness constraints remain the final database authority.
- Planned moves are checked against one another. A replacement may be reused
  for disjoint stays, but cannot be used for overlapping affected stays.
- Confirmation acquires owner locks, the accommodation-type availability lock
  and sorted source/replacement unit locks. It rereads impact, status, occupancy
  and candidate availability after locking. Any impact/token change requires
  a fresh preview. Booking selection and manual reassignment also recheck unit
  status after locking, preventing an old ACTIVE read from assigning an
  already deactivated unit.
- Checked-in bookings and physical occupancy prevent deactivation. This route
  never moves checked-in guests, records checkout or cancels bookings.
- Only the physical unit ID changes on affected assignment rows. Assignment
  IDs, ownership, dates and blocking flags survive; reservation statuses,
  snapshots, agreed prices and payments are preserved.
- Assignment updates, existing audit records and unit status change share one
  transaction. Validation, database or audit failure aborts the operation.
- `PATCH /api/v1/accommodation-units/:id` rejects direct INACTIVE/MAINTENANCE
  updates or type changes when live blocking assignments/occupancy exist.
  Activation, naming and descriptions retain their existing behavior. Completed
  historical ranges alone do not require reassignment.

The current payment-request schema has **no expiry timestamp or automatic
expiration policy**. A blocking `PENDING_REVIEW` hold remains valid until review
releases/transfers it. Released holds (`blocksAvailability: false`), including
released expired reservation inventory, are excluded. The feature does not
invent an expiry duration or silently release pending payment evidence.

## Modal errors

Validation returns `400`, missing units `404`, and business conflicts `409`.
Conflict responses add stable `code` and `assignmentIds` fields:

```json
{
  "statusCode": 409,
  "error": "Conflict",
  "code": "REPLACEMENT_UNAVAILABLE",
  "message": "Replacement is occupied, held or assigned for overlapping dates",
  "assignmentIds": ["00000000-0000-4000-8000-000000000004"]
}
```

| Code | Dashboard handling |
| --- | --- |
| `STALE_PREVIEW` | Reload preview and require approval of the updated plan. |
| `CHECKED_IN` | Block confirmation; staff must finish the existing guest-departure workflow. |
| `UNRESOLVED_ASSIGNMENTS` | Require one approved replacement for every affected assignment. |
| `INVALID_REPLACEMENT` | Show active/type/capacity requirements on the selected assignment. |
| `REPLACEMENT_UNAVAILABLE` | Reload suggestions; the selected unit is blocked or the plan competes with itself. |
| `INVALID_ASSIGNMENT` | Resolve the inconsistent booking/hold through the existing workflow. |
| `CATALOG_CAPACITY_REQUIRED` | Keep the minimum active units needed by the active type/packages. |
| `BOOKING_CONFLICT` | Database concurrency/overlap conflict; reload preview before retrying. |
| `DEACTIVATION_REQUIRES_REVIEW` | Direct PATCH is blocked; open the preview workflow. |
| `DEACTIVATION_FAILED` | `500`: transaction could not save; refresh before retrying. |

Preview blockers additionally include `NO_COMPATIBLE_REPLACEMENT`. Show
`catalogBlocker`, `hasCheckedInOccupant` and unresolved rows even when the lists
are empty. A stale preview is not permission to retry without renewed approval.

## Audit

Each reservation move uses `RESERVATION_UNITS_ASSIGNED`; payment holds use
`booking_payment_request.units_reassigned`. The aggregate
`ACCOMMODATION_UNIT_DEACTIVATED` entry includes the actor, original unit, prior
status, assignment IDs, replacements and booking/payment-request references.
All entries are written through AuditService in the same transaction.

## Frontend integration

1. Gate the action by the required permissions and fetch a fresh preview when
   opening the deactivation modal.
2. Display affected bookings/holds, dates, statuses, proposed replacements,
   occupancy and blockers. Preserve the returned preview token.
3. Collect explicit Admin approval of every assignment. Send assignment IDs
   and replacement physical-unit IDs to the confirmation route, including an
   empty array for an unused unit.
4. Disable repeated submission while saving. Display structured errors without
   closing the modal; refresh/reapprove when the reviewed state changes.
5. After success, refresh physical inventory, affected reservation assignments
   and payment-review held-unit lists. Do not locally pretend success or send
   a second direct PATCH to deactivate the unit.

HTTP E2E tests use mocked services, as the existing repository suite does.
Database exclusion enforcement and rollback are provided by the existing
PostgreSQL/Prisma transaction mechanisms; live database concurrency/rollback
verification is a separate step against an explicitly approved disposable test
DB. No configured resort database is accessed for these tests.

## Local verification

- `npm run lint`: passed.
- `npm run build`: passed (Prisma generation and Nest compilation).
- `npm test -- --runInBand --silent`: 520 tests passed across 57 suites.
- `npm run test:e2e -- --runInBand --silent`: 179 HTTP tests passed across 28 suites.
- No migrations or configured database writes were performed.

## Files changed

New files:

- `src/accommodations/unit-deactivation.service.ts`
- `src/accommodations/unit-deactivation.controller.ts`
- `src/accommodations/unit-booking-safety.ts`
- `src/accommodations/dto/unit-deactivation.dto.ts`
- `src/accommodations/unit-deactivation.service.spec.ts`
- `test/unit-deactivation.e2e-spec.ts`
- `docs/unit-deactivation.md`

Modified files:

- `src/accommodations/accommodations.module.ts`
- `src/accommodations/accommodations.service.ts`
- `src/accommodations/accommodations.service.spec.ts`
- `src/audit/audit.constants.ts`
- `src/payments/booking-payment-requests.service.ts`
- `src/payments/booking-payment-requests.service.spec.ts`
- `src/reservations/reservation-confirmation.service.ts`
- `src/reservations/reservation-confirmation.service.spec.ts`
- `src/reservations/reservation-management.service.ts`
- `src/reservations/unit-occupancy.ts`
- `docs/frontend-integration-guide.md`
- `docs/plans/current.md`
