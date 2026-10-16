# Unified Staff Booking Review and Assignment

**Updated:** 2026-10-16 (Asia/Manila)
**Status:** Implementation complete for the approved backend scope. Parts 1–4
are implemented, the disposable development database was reset and reseeded,
and the migration and HTTP E2E gates pass. Live frontend verification remains
deployment-gated.

## Objective

Give staff one booking list and one initial-payment review action. A valid
customer submission remains a `BookingPaymentRequest` in `PENDING_REVIEW` with
its held units. Approving its full payment or required downpayment creates one
`CONFIRMED` reservation atomically; rejection belongs to the request, releases
its hold and preserves the submission history.

## Confirmed decisions and defaults

Decisions for this plan:

- Show pending bookings and their assigned units in one unified staff list.
- Keep review holds until staff action. No review timer, payment deadline,
  automatic expiry or automatic cancellation is introduced.
- Initial-payment approval confirms the booking without a second booking
  approval. Full settlement remains required before check-in and checkout.
- Allow staff to replace pending unit assignments atomically.
- Customer submission does not create a reservation before payment approval.
- Remove `ReservationStatus.PENDING` and `ReservationStatus.REJECTED` from the
  active reservation lifecycle. A reservation is created as `CONFIRMED` only
  after approval and can later be checked in, checked out or cancelled.
- Rejection is represented by `BookingPaymentRequest.REJECTED`. A reservation
  is never created merely to mark an unverified customer booking rejected.
- `Reservation.CANCELLED` is reserved for a booking that already became a
  reservation and is later cancelled through the reason-required settlement
  workflow.

Additional confirmed defaults:

- Preserve `BookingPaymentRequest` before approval and `Reservation` afterward.
  One staff list does not require creating a reservation at submission.
- Preserve separate request and reservation references/IDs, expose their links,
  and refresh the selected item after approval. A single permanent identity
  across approval is not part of this plan unless explicitly requested.
- Retain Needs reconciliation for proof submissions that cannot safely hold
  inventory or be approved. Do not promise an alternative/refund automatically;
  staff must resolve the received-funds situation through an explicit workflow.

## Current implementation to preserve

The source review found that combined initial-payment approval, downpayment
support, automatic concrete-unit selection, review holds, rejection release,
transactional approval and assignment transfer already exist. Staff review
responses already expose held units. Customer requests become reservation rows
only after approval, so pending requests are now projected into the unified
staff listing without creating duplicate reservation rows. Pending-request
reassignment is implemented through the guarded review route.
The old reservation-level pending/rejected confirmation path must be removed;
it is no longer part of the customer workflow.

Relevant implementation:

- `src/payments/booking-payment-requests.service.ts`: submission and holds.
- `src/payments/booking-payment-request-review.service.ts`: review and evidence.
- `src/reservations/reservations.service.ts`: capacity and reviewed creation.
- `src/reservations/reservation-management.service.ts`: reservation management.
- `src/reservations/reservation-stays.service.ts`: settlement/readiness gates.
- `prisma/schema.prisma` and assignment exclusion migrations: persistence.

## End-to-end behavior

1. Customer selects dates, package, guest count and supported extras. Display
   availability and the authoritative quote before payment/proof submission.
   Quotes and availability reads do not reserve inventory.
2. Submission rechecks saved pricing intent, required initial amount, capacity,
   active eligible units, overlaps and current overdue occupancy under existing
   locks and transactions. A valid request remains `PENDING_REVIEW`, holds
   inventory and appears Pending with its concrete units in the staff list.
3. Staff reviews proof, external reference, initial amount, balance and assigned
   units. The approval retains the required active receiving-account selection.
   Reassignment is optional and never verifies payment.
4. Approve rechecks eligibility and atomically creates the Confirmed reservation
   and initial ledger payment, links evidence and transfers existing assignments.
   A downpayment confirms the booking but leaves the remaining balance due.
5. Reject requires the existing reason, preserves proof/review/audit history and
   releases availability holds. It marks the payment request `REJECTED`; it
   creates no reservation or approved payment and does not itself issue a refund.
6. Guests may settle balances online or onsite through existing routes. Pending
   balance proofs do not count as verified money. Stay readiness continues to
   block check-in and checkout while payment or other blockers remain.

## Unified staff list contract

The authenticated read projection is available at route `GET /bookings`, with
`reservations:read` for access and payment-review detail/actions retaining their
existing permission requirements. Review the projected fields for least
privilege; list access must not expose private proof URLs or bypass review guards.
Existing `GET /reservations` remains reservation-only for compatibility.

Each item must distinguish its source and expose a stable source-qualified key,
request ID when applicable, nullable reservation ID, relevant references,
display status, verification state, payment option, required initial amount,
verified payment summary where available, submitted amount separately from
verified paid amount, balance information, stay/package/contact summaries,
held or assigned units and `inventoryHeld`. Return money as decimal strings.

Use backend filtering, deterministic sorting and pagination across the combined
set. Define page defaults/limits and supported status/date/search filters in the
DTO before implementation. Do not merge independently paginated frontend lists.
Approved requests must not duplicate their linked reservations. Use a consistent
read snapshot for rows/counts and approval transitions. Return only the contact
and financial fields needed by the authorized screen.

Display mapping:

| Stored state | Staff display | Inventory/action meaning |
| --- | --- | --- |
| Request `PENDING_REVIEW` | Pending | Hold retained; approve/reject/reassign |
| Request `REQUIRES_RECONCILIATION` | Needs reconciliation | Show actual hold state; no inventory promise |
| Request `REJECTED` | Rejected | Hold released; history retained |
| Approved request + linked reservation | Reservation lifecycle status | One list item from the reservation |
| Existing reservation | Existing lifecycle status | Preserve current permitted actions |

Keep request review status, reservation lifecycle and verified payment state
separate in the API. Do not invent a reservation enum value for reconciliation.
`PENDING_REVIEW`, `REQUIRES_RECONCILIATION` and `REJECTED` belong to payment
requests. Reservation lifecycle values after this cleanup are `CONFIRMED`,
`CHECKED_IN`, `CHECKED_OUT` and `CANCELLED`.

## Pending unit reassignment

The implemented route `PUT /booking-payment-requests/:id/assignments`, guarded by
`reservations:assign` and the same authentication/audit conventions as existing
`PUT /reservations/:id/assignments`.

- Initially permit only review-pending requests that hold inventory. Return a
  conflict for approved, rejected or reconciliation requests; resolving a
  reconciliation case is not an implicit side effect of reassignment.
- Use saved accommodation requirements, not mutable current package contents.
  Validate required quantities, eligibility, capacity, active units, duplicates,
  overlap and overdue occupancy. Exclude the request's own hold from conflicts.
- Serialize against approval/rejection with the existing request lock. Follow
  established lock order and acquire old/new unit locks deterministically.
- Replace allocations in one transaction under the existing PostgreSQL
  exclusion protection. On failure, retain every original allocation.
- Treat an unchanged assignment as a safe no-op; audit successful changes without
  exposing private media identifiers. Approval must use the latest held units.

## Availability, reconciliation and operational edge cases

Availability protection covers accommodation requirements and shared day-tour
capacity. Extras quantity limits are per-booking validation; this work does not
introduce dated pooled extras stock or reserve on-site rental equipment.

The frontend should prevent ordinary unavailable selections, but an external
transfer may precede a backend capacity/price race. Preserve the existing
reconciliation capture behavior instead of discarding proof or falsely claiming
inventory. Approval must never silently override a conflict or invent a payment.
Make hold state and required staff follow-up explicit.

Pending holds have no automatic timeout. Surface review age and past-arrival
requests for staff attention. Keep existing date/approval eligibility checks;
this plan does not authorize late confirmation or silently release old holds.
Repeated approvals/rejections and submission retries retain existing idempotency
behavior. Concurrent approve/reject/reassign operations must have one valid
outcome without duplicate money, reservations or allocations.

Walk-ins retain full staff-verified payment and immediate confirmation. They must
not leave a persisted pending reservation; validate payment and assignment before
creating the confirmed row, or roll back the whole transaction on failure.
Retired unpaid creation routes remain retired. Do not add admin advance-booking
creation, refund automation, payment providers, notifications, reporting or
unrelated lifecycle changes.

## API, data and frontend impact

Retain current submission/lookup, request list/detail/approve/reject, reservation
assignment, balance payment and stay routes. Add only the unified projection and
pending assignment route described above. Synchronize Zod DTOs, OpenAPI examples,
permission checks, decimal-string schemas and the frontend integration guide.

The lifecycle cleanup requires Prisma/schema and contract changes: remove
reservation-level `PENDING` and `REJECTED`, remove their confirmation and payment
submission branches, and update status filters, examples, seeds and tests. The
authorized target database is disposable, so reset/reseed it rather than
backfilling or retaining old reservation rows. Do not treat that shortcut as a
production rollout strategy; any non-disposable environment would require a
reviewed compatibility migration and data audit. Preserve all booking-request
proof, payment and audit records created by the new workflow.

Frontend handoff: use the unified list, render units while pending, provide
source-aware detail/reassignment/review actions, and replace a request item with
its linked reservation after approval. Hide a second customer-booking confirm
button. Preserve permission-aware proof review and receiving-account selection.
Correct balance copy to say full settlement is required before check-in.
Frontend implementation and deployment are separate work; this backend plan
includes the contract and handoff, not changes to another repository.

## Implementation sequence and acceptance

1. Remove reservation-level `PENDING` and `REJECTED` paths, update the Prisma
   enum/contracts, make walk-ins create confirmed rows only, and allow balance
   submissions only for confirmed reservations.
2. Define projection DTOs, status/filter semantics, least-privilege fields and
   compatible endpoints. Verify request actions versus reservation cancellation.
3. Implement unified server-side listing, consistent pagination and deduplication.
4. Implement pending assignment replacement with locks, rollback and audit.
5. Align examples, tests and frontend handoff; record actual verification here.

## Implementation record

- Part 1 removed reservation-level `PENDING` and `REJECTED`, changed the
  reservation default and walk-in creation path to `CONFIRMED`, removed the
  obsolete confirmation/payment branches, and added a disposable-database
  migration that refuses to rewrite old reservation rows.
- Part 2 added `GET /api/v1/bookings` with source-qualified keys, request and
  reservation status fields, decimal-string financial fields, held/assigned
  units, deterministic merged pagination, date/type/status/search filters and
  approved-request deduplication.
- Part 3 added pending request reassignment with request/availability/unit
  locks, saved-snapshot validation, overlap and overdue-occupancy checks,
  released historical holds, audit records and rollback through the enclosing
  transaction.
- Part 4 aligned seed data, examples, DTOs and lifecycle/payment tests and
  added focused unified-list and reassignment regression coverage.

Local verification completed: `npm test -- --runInBand` (74 suites, 775
tests), `npm run lint`, `npm run build`, and the complete HTTP E2E suite with
the test-only feature flags (34 suites, 254 tests). The disposable PostgreSQL
database applied all 50 migrations before the reset; the development Neon
database was reset and reseeded with the guarded target check, then the new
status-cleanup migration was deployed successfully.

Required proof:

- Full-payment and downpayment approval each create exactly one Confirmed
  reservation and one initial payment, with no second approval action.
- A new customer submission creates no reservation before approval; rejected
  submissions remain request history and no reservation is created.
- No committed reservation has `PENDING` or `REJECTED` status. Reservations use
  cancellation only after confirmation; walk-ins commit as confirmed.
- Pending units are visible; rejection releases capacity and preserves evidence.
- Unified filtering/pagination is deterministic and approval creates no duplicate
  item; pending submitted money is never presented as verified payment.
- Reassignment meets saved requirements; conflicts preserve original allocations.
- Concurrent reassignment, competing submissions and approve/reject races cannot
  double-book or duplicate ledger entries. Exercise real constraints only on an
  explicitly approved disposable database.
- Reconciliation remains visible without promising inventory; unattended holds
  persist until an existing explicit staff action releases/transfers them.
- Permissions, public lookup, walk-ins, balance payments and check-in/checkout
  gates retain their existing protections. Reservation payment submissions no
  longer accept a pending reservation because that state is removed.

Run Prisma generation if needed before lint/type checks, then relevant unit,
HTTP E2E and disposable-database concurrency tests, lint and build. Inspect the
final diff and report blockers separately. Live frontend HTTP behavior and
cross-process concurrency remain deployment-gated follow-up verification; the
backend implementation and authorized development-database recovery are
complete.
