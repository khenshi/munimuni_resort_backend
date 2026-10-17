# Customer Checkout Holds and Staff Advance Booking — Archived 2026-10-17

**Updated:** 2026-10-17 (Asia/Manila)
**Status:** Completed and archived. Customer timed checkout holds and the
protected Admin staff advance-booking hold/completion flow are implemented.
All 52 migrations are applied on the configured development database.
Performance observations remain below as follow-up evidence, not unfinished
plan acceptance work.

## Objective

Give a customer a server-enforced, configurable payment window before payment
is submitted. When the customer proceeds to payment, the backend must validate
the authoritative quote, shared day-tour capacity, and concrete accommodation
units in one transaction, then hold the required inventory for ten minutes by
default. The customer submits manual-transfer proof during that window. Staff
reviews the submitted proof; approval creates one confirmed reservation and
the initial payment, while rejection releases the hold and preserves the
request history.

The temporary checkout hold and the submitted payment-review request are
separate lifecycle records. A customer can start a new hold after expiry. A
frontend countdown is only presentation; the backend expiry is authoritative.

## Admin staff advance-booking extension

The Admin frontend uses the same authoritative snapshot and inventory rules but
has a separate protected lifecycle:

1. `POST /api/v1/checkout-holds/staff` starts a hold only when staff enters the
   Payment step. It requires `reservations:create` and `payments:create`, uses
   `checkoutHoldMinutes`, and returns a `STAFF-HOLD-...` reference.
2. `GET /api/v1/checkout-holds/staff/:reference` requires
   `reservations:read` and `payments:read`.
3. `POST /api/v1/checkout-holds/staff/:reference/complete` accepts exact
   amount, active `paymentAccountId`, external transfer reference, completion
   idempotency key and proof file. It requires only `reservations:create` and
   `payments:create`.
4. Completion validates the still-active hold, resolves payment method and
   receiving-account snapshot from the account service, writes evidence
   directly to the new Payment, creates one confirmed advance reservation and
   initial payment, transfers held unit ownership in place, converts the hold,
   and records audit/notification events in one transaction.
5. Staff completion never creates a `BookingPaymentRequest` and never requires
   `payments:review`. Full and downpayment options remain supported; a
   downpayment confirms while leaving a balance due.

Staff references are intentionally outside the public `HOLD-...` reference
grammar, so the public payment-proof endpoint cannot consume an Admin hold.
Completion idempotency fingerprints include the staff reference, amount,
payment account, external reference and proof bytes. Identical retries return
the original reservation/payment result; changed intents return `409`.

## Confirmed decisions

- The timer starts when the customer clicks **Proceed to payment**, after the
  final quote and booking details are ready.
- Payment remains a manual transfer with an uploaded proof file and an
  external transfer reference. No payment-gateway automation is introduced.
- The default payment window is ten minutes and is configurable by staff in
  the singleton resort settings record.
- A submitted proof that arrives before expiry becomes `PENDING_REVIEW`.
  Its inventory hold remains until staff approves or rejects it.
- The hold covers both concrete accommodation units and shared day-tour
  guest capacity. Extras do not become dated inventory in this plan.
- An expired hold cannot be extended or reused. The customer starts a new
  checkout hold.
- A proof submitted after expiry is automatically rejected. The payment proof
  and request history may be retained for customer-support investigation, but
  the system creates no verified payment and no reservation.
- An amount mismatch is automatically rejected with a structured reason and
  customer-support follow-up outside this workflow.
- The saved quote and required initial amount are frozen when the hold starts.
  A later settings or catalog change does not change an active hold's amount.
- Active and expired temporary holds do not appear in the unified staff booking
  list. Submitted payment requests and their rejected history remain available
  through the appropriate staff review/history routes.
- Reconciliation is removed from the booking workflow. There is no
  `REQUIRES_RECONCILIATION` payment-request status or `NEEDS_RECONCILIATION`
  unified-list status.
- Rejection keeps structured reason data in addition to staff-readable text.
  The reason is retained for audit and support; it does not create a ledger
  payment or reservation.
- Reservation lifecycle remains `CONFIRMED`, `CHECKED_IN`, `CHECKED_OUT`, and
  `CANCELLED`. A reservation is never created merely to reject a customer
  payment attempt.
- A full payment or an approved downpayment creates the reservation as
  `CONFIRMED` in one transaction. A downpayment leaves the remaining balance
  due, but does not require a second booking-approval action.
- Existing confirmed-reservation reassignment remains available before
  check-in when the replacement unit is active, type-compatible, unoccupied,
  and free for the saved dates.
- The deployed database is disposable development data. The implementation
  may remove obsolete enums/columns and reset/reseed the database; no legacy
  reservation compatibility path is required.

## Status model

### Temporary checkout hold

The new `CheckoutHold` record uses a small lifecycle such as:

| State | Meaning |
| --- | --- |
| `ACTIVE` | Customer may submit the manual payment proof before `expiresAt`. |
| `EXPIRED` | The payment window ended; inventory has been released. |
| `CONVERTED` | Customer proof was submitted in time and the hold became a payment-review request, or staff completion converted it directly into a confirmed reservation/payment. |

An explicit cancellation/release operation may use a separate terminal state
only if the implementation needs to distinguish it from natural expiry. It
must never leave blocking inventory behind.

### Booking payment request

The request is created when proof is submitted, not when the customer merely
opens the payment screen:

| State | Meaning |
| --- | --- |
| `PENDING_REVIEW` | Proof is present, the hold is valid, and staff may approve, reject, or reassign units. |
| `APPROVED` | Staff verified the initial payment; one confirmed reservation and one initial ledger payment exist. |
| `REJECTED` | The proof or payment attempt was not accepted; inventory is released and history remains. |

Structured rejection codes should cover at least `PAYMENT_WINDOW_EXPIRED`,
`AMOUNT_MISMATCH`, `INVENTORY_UNAVAILABLE`, and `PAYMENT_PROOF_INVALID`.
`PRICE_CHANGED` should only be used for a hold-integrity failure because the
normal customer quote is frozen at hold creation.

### Reservation

Reservations use only:

```text
CONFIRMED -> CHECKED_IN -> CHECKED_OUT
     \-> CANCELLED
```

Cancellation remains the reason-required settlement workflow for an existing
reservation. `PENDING` and `REJECTED` are not reservation statuses.

## Data ownership and schema direction

### Resort settings

Add `checkoutHoldMinutes` to the singleton `resort_settings` record with a
default of `10` and a bounded positive range. Add it to the authenticated
settings DTO, update validation and audit snapshots, and seed the default.
The public customer API returns the calculated `expiresAt`; it does not need to
expose the setting as a separate trust boundary.

When a hold is created, calculate `expiresAt` from the setting and persist it.
Changing the setting affects new holds only. Existing holds never gain time or
change their saved quote because staff changed the setting.

### Checkout hold

Add a `CheckoutHold` model that owns the live ten-minute reservation and its
immutable checkout snapshot. It should retain at least:

- public-safe hold/reference identity and idempotency key;
- package, package type, stay dates, guest count and contact details;
- the authoritative booking snapshot and pricing snapshot;
- payment option, downpayment percentage and required initial amount;
- `createdAt`, `expiresAt`, and terminal conversion/expiry timestamps;
- hold status and the link to the resulting payment request when customer
  proof is submitted; staff completion creates no request and records its
  payment through the completion idempotency fingerprint;
- child ownership of the concrete unit-hold rows.

The hold owns temporary inventory, not payment evidence. It must retain enough
snapshot data to keep the quote and required amount stable for its ten-minute
window and to reconstruct a support history after expiry. It is the only source
of the pre-payment booking snapshot. Hold rows must be retained while a linked
payment request or reservation depends on them; expiry or conversion changes
their lifecycle status and does not delete their snapshot.

### Booking payment request

Keep `BookingPaymentRequest` as the submitted-proof and staff-review record.
It references the originating checkout hold for booking details and retains
only payment-review data: the frozen required initial amount or other
authoritative financial values needed for review, actual submitted amount,
external reference, uploaded evidence, reviewer data, rejection code/reason,
idempotency data and proof-submission time. It must record the proof-submission
time separately from the hold start time where the distinction matters.

Do not copy `bookingSnapshot` into `BookingPaymentRequest`. The hold snapshot
and the final reservation snapshot are the two intentional booking snapshots:
the first owns the pre-payment lifecycle and the second preserves the approved
booking history. The request joins to the immutable hold for package, dates,
guests, assignments and quote details, avoiding two mutable sources of the
same booking data while preserving rejected and late-proof history.

The current request schema assumes proof is present. Do not make all proof
fields nullable merely to represent a customer who has not reached payment;
that is the reason for the separate hold record.

### Unit and capacity ownership

Extend the existing reservation-unit-assignment ownership model so a row is
owned by exactly one of:

- a reservation accommodation requirement;
- a `BookingPaymentRequest` review hold; or
- a `CheckoutHold` temporary hold.

Preserve the PostgreSQL exclusion constraint and `blocksAvailability` flag.
Add the hold relation, uniqueness, foreign key and owner check in the new
migration. A converted hold keeps its concrete unit rows and changes their
owner transactionally rather than selecting a different unit after proof
submission.

Shared day-tour capacity is not represented only by unit rows. Availability
queries must count active checkout holds together with confirmed/checked-in
reservation demand and submitted payment-review requests. Expired or released
holds must not count.

## End-to-end workflow

1. The customer selects dates, package, guest count and supported extras. Quote
   and availability reads remain advisory and create no hold.
2. The customer clicks **Proceed to payment**. The hold-start transaction:
   - locks the package/date/capacity keys and eligible accommodation types;
   - calculates the authoritative quote and required full/downpayment amount;
   - checks shared day-tour capacity, guest limits, active units, overlapping
     assignments and overdue physical occupancy;
   - selects concrete units deterministically;
   - creates the `ACTIVE` hold with its frozen snapshot and `expiresAt`;
   - creates blocking unit rows and returns the snapshot, amount and server
     expiry timestamp.
3. The customer transfers the amount shown by the frozen snapshot. The
   frontend displays the server expiry and can refresh the same hold without
   restarting it.
4. The customer submits the proof, amount and external reference against the
   hold. The transaction locks the hold, verifies it is still active, validates
   the proof submission and exact required amount, then converts the hold to a
   `PENDING_REVIEW` request linked to the same hold while retaining its unit
   rows. The request does not create a second booking snapshot.
5. If proof arrives after expiry, the server creates or records a rejected
   payment request with `PAYMENT_WINDOW_EXPIRED` and retains the supplied proof
   for support. It releases any remaining hold rows and creates no payment or
   reservation.
6. If the amount does not match, the server rejects the request with
   `AMOUNT_MISMATCH`, releases the hold, retains the evidence and creates no
   verified payment or reservation.
7. Staff reviews a `PENDING_REVIEW` request. Reassignment remains optional and
   uses the saved requirements and existing lock order. It never verifies a
   payment.
8. Staff approval verifies the saved proof, receiving account and required
   initial amount, then atomically converts the request's held units into the
   reservation's assignments, creates the confirmed reservation and records
   the initial payment. Full payment produces a zero balance; downpayment
   leaves the remaining balance due.
9. Staff rejection requires a reason, sets `REJECTED`, releases all blocking
   unit rows, preserves evidence/audit history and creates no ledger payment.
10. Check-in and checkout retain their existing full-payment, occupant,
    assignment, physical-occupancy, rental and timing gates.

## Expiry and concurrency rules

- The backend, not the browser clock, decides whether a hold is active.
- No hold extension is allowed. A customer whose hold expires starts a new
  hold with a new idempotency key.
- Every hold-start, proof-submit, approval/rejection, availability-read path
  that allocates inventory, and staff reassignment path must expire stale holds
  under the same advisory/unit locks before competing for inventory.
- Expiry must update blocking assignment rows to `blocksAvailability = false`
  in a transaction. Filtering by `expiresAt` alone is insufficient because the
  PostgreSQL exclusion constraint would still see the stale blocking row.
- Lazy transactional expiry is required for correctness. A background cleanup
  job may improve housekeeping but is not the source of truth.
- Concurrent hold attempts for the same package/date/capacity must have one
  authoritative winner. A failed attempt returns an availability conflict
  before payment can proceed.
- Concurrent proof submission and expiry must have one outcome. A proof that
  loses the lock after expiry is rejected; it must never create a confirmed
  reservation or verified payment.
- Concurrent approval, rejection and reassignment must remain idempotent and
  must not duplicate reservations, payments or assignments.
- All active holds and review requests use the existing PostgreSQL exclusion
  protection for unit/date overlap. Database constraints remain the final
  authority.

## Unified staff booking contract

Keep `GET /api/v1/bookings` as the authenticated unified view. It combines:

- submitted `PENDING_REVIEW` and `REJECTED` payment requests as request rows;
- reservations using `CONFIRMED`, `CHECKED_IN`, `CHECKED_OUT` or `CANCELLED`;
- no temporary `CheckoutHold` rows;
- no duplicate row for an approved request linked to its reservation.

Remove `NEEDS_RECONCILIATION` from the display projection and remove
`REQUIRES_RECONCILIATION` from request filters, response schemas, examples,
notifications and action mappings. A request row must expose its structured
rejection code where applicable, `inventoryHeld`, source-qualified identity,
request/reservation IDs, saved units, payment option, required initial amount,
submitted amount, payment summary where available, and decimal-string money.
Private proof URLs remain limited to the existing authorized detail route.

Display behavior:

| Stored state | Staff display | Allowed action |
| --- | --- | --- |
| Request `PENDING_REVIEW` | Pending | View proof, approve, reject, or reassign held units |
| Request `REJECTED` | Rejected/history | View history only |
| Reservation lifecycle state | Reservation state | Existing reservation actions |
| Active/expired checkout hold | Not listed | Customer checkout/expiry path only |

Pagination, filtering, deterministic sorting, search, date/type filters,
approved-request deduplication and source-qualified keys remain server-side.
Existing reservation reads and cancellation/settlement contracts retain their
current permission and lifecycle protections.

## Customer API and frontend handoff

Add a public checkout-hold start/read contract and adapt the existing public
payment-proof submission contract to reference the hold. Exact route names must
follow current controller conventions, but the contract must provide:

- a start request with booking details, selected extras, payment option and
  idempotency key;
- a response containing the hold identity, frozen quote, required amount,
  assigned units where relevant, payment-account information already exposed by
  the public payment-account route, and server `expiresAt`;
- a refresh/read response that does not create a new hold;
- a proof submission that includes the hold identity, actual amount,
  external reference, proof file and idempotency key;
- clear `410`/conflict behavior for an expired hold and a rejected request
  response for late or mismatched proof;
- no private media URL in the hold-start or unified list response.

Update `docs/frontend-integrations/unified-bookings.md` and add
`docs/frontend-integrations/checkout-holds.md` with the server-timed countdown,
retry/refresh
behavior, expiry, rejection codes, downpayment confirmation behavior and the
fact that customer-support handling is outside the reservation/payment ledger.

The frontend must disable payment submission after the server expiry, but the
backend must still enforce expiry and return a stable error if a stale client
submits. It must not restart a hold on page refresh or automatically retry a
late transfer as a new payment.

## Implementation sequence

### Part 1 — Schema, settings and status contract

- Add `checkoutHoldMinutes` to `ResortSetting`, settings DTOs, update logic,
  audit values, defaults and seed fixtures.
- Add `CheckoutHold` and its status, snapshot, expiry, idempotency and request
  link fields.
- Remove the duplicated `BookingPaymentRequest.bookingSnapshot` ownership and
  make the request depend on its immutable `CheckoutHold` relation for booking
  details. Keep payment-specific amounts and submitted-proof fields on the
  request.
- Extend assignment ownership for temporary holds while preserving the owner
  check, uniqueness and exclusion constraint.
- Remove `REQUIRES_RECONCILIATION` and replace the old conflict field/enum with
  structured rejection codes appropriate for automatic rejection.
- Update Prisma-generated contracts, migrations, examples and OpenAPI schemas.

### Part 2 — Transactional hold service

- Implement hold creation, refresh/read, expiry and release with advisory and
  unit locks.
- Freeze quote and required amount at hold creation.
- Select concrete units and reserve shared day-tour capacity atomically.
- Add stale-hold release before every allocation path that can compete with a
  hold. Confirm that released rows no longer conflict with the exclusion
  constraint.

### Part 3 — Proof submission and automatic rejection

- Adapt public proof submission to convert an active hold into
  `PENDING_REVIEW`.
- Reject expired holds, amount mismatches and invalid hold integrity without
  creating a payment or reservation.
- Preserve rejected proof/evidence and structured reason data for support.
- Keep idempotent retry behavior and prevent a late retry from creating a new
  hold implicitly.

### Part 4 — Staff review and unified list alignment

- Keep approval as one atomic reservation/payment/assignment conversion.
- Keep rejection and pending assignment replacement, limited to valid review
  requests.
- Remove reconciliation actions, filters, notifications, status labels and
  frontend mappings.
- Keep temporary holds out of the unified staff booking list while exposing
  rejected request history and reason codes.

### Part 5 — Seeds, docs and verification

- Add active, converted, expired, rejected-late, amount-mismatch and
  downpayment fixtures without using removed reservation statuses.
- Update test accounts, examples, frontend guides and reset coverage checks.
- Reset/reseed only the authorized disposable development database after the
  new migration is deployed.

### Part 6 — Admin staff advance booking

- Add protected staff hold start/read routes using a separate `STAFF-HOLD-...`
  reference namespace and actor-scoped hold idempotency.
- Add protected multipart completion with exact amount, active payment-account
  resolution, direct Payment evidence, atomic reservation/payment creation,
  assignment transfer, hold conversion, audit and notifications.
- Preserve FULL and DOWNPAYMENT behavior, keep walk-ins unchanged, and never
  create a `BookingPaymentRequest` for staff completion.
- Add the Admin frontend contract, route OpenAPI details, service tests and
  protected route tests without changing public customer checkout.

## Acceptance and verification

Required behavior:

- Setting updates accept only the bounded hold duration and audit the change.
- A ten-minute default hold returns a server expiry and does not change when
  the browser refreshes.
- Two concurrent customers competing for the same units/day-tour capacity
  cannot both receive active holds.
- An expired hold releases concrete units and shared capacity and no longer
  violates the PostgreSQL exclusion constraint.
- A timely proof becomes `PENDING_REVIEW` and remains held until staff action.
- An expired or amount-mismatched proof becomes `REJECTED`, preserves evidence,
  and creates no `Payment` or `Reservation`.
- Approved full-payment and downpayment requests each create exactly one
  `CONFIRMED` reservation and one initial payment.
- Rejection releases inventory and preserves request/audit history.
- No reservation has `PENDING` or `REJECTED` status, and no API exposes
  reconciliation statuses.
- Unified staff pagination is deterministic, excludes checkout holds, and does
  not duplicate an approved request and its reservation.
- Confirmed reservation reassignment still works before check-in and rejects
  unavailable, inactive, occupied or overlapping units transactionally.
- Concurrent hold, expiry, proof-submit, approve, reject and reassignment races
  cannot double-book units, capacity, payments or reservations.
- Public lookup, receiving-account selection, permissions, private media
  protection, balance payments and check-in/checkout gates remain intact.

Run Prisma generation, focused unit tests, HTTP E2E tests, lint, build and
disposable PostgreSQL concurrency checks. Use `npx prisma migrate deploy` for
the development target and the guarded `npm run db:reset:testing` workflow only
after the schema and seeds pass locally. Never generalize this disposable reset
authority to a production or non-disposable database.

## Current baseline and scope boundaries

Already implemented before this plan:

- reservation lifecycle cleanup to `CONFIRMED`, `CHECKED_IN`, `CHECKED_OUT` and
  `CANCELLED`;
- unified staff booking projection and source-aware pagination;
- customer payment-request approval/rejection with downpayment support;
- concrete unit selection, review holds and pending-request reassignment;
- atomic approval/payment/reservation creation and existing stay gates;
- seed alignment, frontend handoff documentation and guarded development reset.

This plan changes the customer entry point to a temporary payment hold and
removes reconciliation from the new workflow. It does not add a payment
gateway, automatic refunds, customer-service case management, rental-equipment
prebooking, dated extras inventory, payroll, reporting or unrelated lifecycle
features.

The disposable development database was reset/reseeded after Parts 1–5 and
already matches the final statuses and hold fixtures. Part 6 introduced a
follow-up check-constraint migration for staff references; all 52 migrations
are applied on the configured development database.

## Implementation record

Implemented in this worktree:

- Added configurable `checkoutHoldMinutes`, `CheckoutHold`, checkout-hold
  routes, expiry release, deterministic unit holds and idempotent refresh.
- Normalized `BookingPaymentRequest` to reference its immutable hold and
  retained payment-proof/review fields on the request.
- Converted timely proof to `PENDING_REVIEW`; late and amount-mismatched proof
  is retained as `REJECTED` with a structured rejection code.
- Kept approval atomic across reservation, payment and assignment ownership;
  removed reconciliation statuses from runtime DTOs and unified booking output.
- Added protected Admin staff advance holds and direct transactional completion;
  staff references cannot be consumed by the public proof route and completion
  retries are fingerprinted across amount, account, reference and proof bytes.
- Reduced hold-start database round trips by using a direct idempotency lookup,
  one expiry pass inside booking preparation, and one ordered query to acquire
  candidate unit locks. Expired idempotent retries still refresh their status.
- Hold creation now checks shared day-tour guest capacity and package guest
  limits while leaving accommodation availability to the authoritative concrete
  unit selection. It reuses the settings already loaded for pricing to set the
  hold expiry. Walk-ins, previews, and public availability responses retain
  their full accommodation checks.
- Staff hold creation emits structured timing for idempotency lookup, transaction
  wait, key lock, booking preparation, unit selection, persistence and commit.
  The log contains durations and outcome only; deployed measurements are still
  needed to identify the next bottleneck.
- Staff completion emits structured timing for the initial idempotency lookup,
  private proof upload, transaction and response loading. A reported successful
  Admin completion took 22.5 seconds through the Next.js proxy. A later
  successful completion timing showed 28,335 ms total: 242 ms lookup,
  19,064 ms private proof upload, 6,718 ms transaction, and 2,311 ms response
  loading. The upload is the largest observed cost; further optimization is
  separate follow-up work.
- Updated settings, seeds, reset data, staff/frontend docs and the migration.

Verification so far:

- `npm run build` passes.
- `npm run lint` passes.
- Full Jest suite passes (`76` suites, `751` tests), including staff hold
  completion and reservation assignment coverage.
- The ordered unit-lock query executes on local PostgreSQL 17 with a Sort below
  the advisory-lock projection. Deployed latency has not yet been measured.
- The available local test database has migrated tables but no packages or
  accommodation units, so it cannot provide a representative hold-start timing
  run. The deployed API exposes the staff routes, but the timing changes remain
  unavailable in this workspace's deployed logs.
- After deployment, two controlled staff holds against the disposable Neon
  development database succeeded using fictional guest details and future
  dates. From this machine, day-tour hold creation took 3,948 ms (preparation
  1,382 ms, unit selection 739 ms) and overnight creation took 3,307 ms
  (preparation 802 ms, unit selection 806 ms). A separate read-only lookup took
  758 ms on a new connection and 95/94 ms on warmed calls. These are local-to-
  Neon timings, not Render request latency; deployed timing logs are still
  needed before another concurrency-sensitive query change. The two fictional
  timing holds were then expired transactionally; verification found zero
  blocking unit assignments remaining.
- Staff HTTP E2E coverage passes (`4` tests) when run outside the sandbox with
  booking changes disabled for the isolated test environment.
- The configured development database reports all 52 migrations applied.
  Prisma diff previously reported only three unrelated foreign-key differences
  on a separate disposable PostgreSQL database.

The stale unit/E2E fixtures were updated to the hold-reference contract and the
full Jest suite now passes. Another database reset is unnecessary.
