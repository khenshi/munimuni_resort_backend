# Booking Changes: Payment-Gated Amendments, Refund Timing, and Cancellations

**Status:** Active implementation plan. Parts 1 through 7 (cutoff settings,
preview eligibility, financial quote/payment choices, payment-gate schema,
temporary holds, change-owned payment review/finalization, expiry handling,
and refund timing) are implemented locally as of 2026-10-30. The backend
feature remains behind the existing `BOOKING_CHANGES_ENABLED` flag until the
deployment checks and rollout prerequisites pass.

## Outcome

Extend the existing guest booking-management workflow so an amendment can be
approved safely when its new payment requirement is higher than the amount
already paid, without replacing the current booking before the guest pays.

The completed workflow must:

- let the guest choose `FULL` payment or `DOWNPAYMENT` for the proposed booking;
- calculate the required payment from the booking's saved `depositPercentage`;
- include the approved change fee in the payment threshold;
- accept either the exact threshold shortfall or the full remaining balance;
- keep the current booking inventory while temporarily holding the proposed
  inventory when payment is required;
- finalize the amendment only after the submitted payment is approved;
- release the proposed hold and mark the request `REJECTED` or `EXPIRED` when
  payment is rejected or the configurable payment window ends;
- calculate the remaining balance after an approved amendment;
- support an excess-payment refund preference for an amendment, with deferred
  `CHECK_IN_DAY` refunds blocking check-in until staff records the payout;
- enforce independently configurable amendment and cancellation cutoffs before
  accepting new requests;
- tell the guest during preview whether submission is currently allowed, with a
  server-derived reason and deadline when it is not;
- keep cancellation approval/decline separate from the later refund action; and
- preserve append-only payment, refund, settlement, audit, and revision history.

## Locked product decisions

These decisions are part of this plan and must not be silently changed during
implementation:

1. Amendment downpayment calculations use the booking's saved
   `depositPercentage`, not the current resort setting. The proposed
   `paymentOption` is selected by the guest as `FULL` or `DOWNPAYMENT`.
2. The approved amendment fee is included in the payment threshold.
3. When more payment is needed, the guest may pay exactly the shortfall needed
   to reach the selected threshold or optionally pay the full revised balance.
4. The payment window is configurable through resort settings. The proposed
   default is 30 minutes, with a setting range of 1 to 1,440 minutes. The
   saved `paymentDueAt` is immutable for each approved payment-gated request;
   later settings changes affect only new gates.
5. A booking with an amendment in `AWAITING_PAYMENT` cannot check in.
6. A `CHECK_IN_DAY` refund must be recorded before check-in. An immediate
   refund is a staff payout action through the existing refund ledger.
7. Cancellation requests only need staff approval or decline. An approved
   cancellation releases its booking inventory and creates the existing refund
   obligation; staff then records the actual refund separately.
8. Payment-window expiry uses a distinct `EXPIRED` request status. The original
   booking remains unchanged when a payment-gated amendment expires.
9. Amendment and cancellation cutoffs are separate configurable resort
   settings, expressed as whole days before the saved check-in time. The
   proposed backward-compatible default for both is `0` days, meaning no
   additional cutoff beyond the existing pre-check-in rules; the business must
   confirm the actual defaults before implementation.
10. A guest must submit an amendment or cancellation before its applicable
    cutoff. A request submitted before the cutoff may finish staff review after
    the cutoff, but it remains subject to payment deadlines, stale validation,
    inventory checks, and the existing no-change-after-check-in rule. Staff
    direct actions are checked at the time of action.

## Current system and gap

The existing booking-management slice already provides email OTP access, guest
previews and requests, staff review, stale-version checks, inventory
revalidation, immutable revisions, booking settlements, linked refunds, and
private refund evidence. Those capabilities remain the foundation.

The additive migrations are applied to the explicitly disposable development
Neon database, the guarded reset/reseed completed there, and the database
concurrency verifier is green. The remaining gates are deployment verification
and rollout prerequisites. The payment-submission review now recognizes
booking-change-owned proofs, creates the canonical reservation payment, and
finalizes the held amendment in the same transaction after approval.

The relevant existing seams are:

- `src/booking-management/booking-management.service.ts` — OTP, preview,
  request, approval, allocation, settlement, and cancellation workflow.
- `src/booking-management/dto/booking-management.dto.ts` — public/staff
  request, preview, decision, settlement, and status contracts.
- `src/payments/payment-submissions.service.ts` and
  `src/payments/payment-submission-review.service.ts` — public proof intake
  and staff approval into the canonical `Payment` ledger.
- `src/payments/payments.service.ts` — append-only payment/refund operations,
  settlement links, and private refund evidence.
- `src/reservations/reservations.service.ts` — authoritative snapshots,
  pricing, availability, and accommodation assignment logic.
- `src/reservations/reservation-stays.service.ts` — check-in readiness and
  blockers.
- `src/settings/` and `prisma/schema.prisma` — singleton resort policy,
  booking fees, checkout windows, and saved booking deposit fields.
- `scripts/verify-booking-change-database.mjs` — disposable-target migration,
  owner-constraint, exclusion, and open-request concurrency proof.
- `scripts/verify-booking-change-deployment.mjs` — fail-closed deployed OpenAPI
  route and booking-change field verification.
- `prisma/migrations/20261004000000_booking_changes/migration.sql` — existing
  booking-change schema and constraints that the additive migration must extend.

The local workflow now evaluates configurable amendment and cancellation
cutoffs during preview, repeats the check at submission/action time, and stores
the applied cutoff on each request for auditability.

Implementation progress: the cutoff settings migration, Manila-time cutoff
evaluator, preview `submissionEligibility` contract, submission-time cutoff
recheck, selected payment option, saved deposit-percentage quote, exact
shortfall/full-payment amounts, and the safe no-shortfall apply path are now
implemented locally. Amendments with a payment shortfall now use the payment-
gated hold/finalization path.
Request-level cutoff snapshots, payment-gate fields, dual inventory holds, and
the `AWAITING_PAYMENT` response contract are active locally. Part 4 added the
configurable payment window, change-owned accommodation assignments, the shared
overlap blocker, and staff approval into `AWAITING_PAYMENT` without mutating the
booking. Part 5 adds the management-token payment-proof route, change-owned
submission records, approval into the canonical payment ledger, atomic held
amendment finalization, and payment rejection cleanup. Part 6 adds a background
expiry worker, lazy expiry cleanup on booking access, `EXPIRED` release
  behavior, and the `BOOKING_PAYMENT_PENDING` check-in blocker. Part 7 adds the
  amendment refund preference, settlement timing/deadline fields, payment-history
  exposure, scheduled-payout validation, and the `REFUND_PAYOUT_DUE` check-in
  blocker. Cancellation approval remains separate from the later refund ledger
  operation. The contract handoff now includes aligned Swagger examples, staff
  settings notes, and DTO-parsing contract tests.

## Financial rules

All values remain PostgreSQL decimals and decimal strings at the API boundary.
No JavaScript number is authoritative for money.

Let:

```text
A = available paid amount
    = active net payments minus outstanding refund obligations

P = revised payable amount
    = current payable amount - current reservation total
      + proposed reservation total + applied change fee

N = proposed reservation total
D = proposed required downpayment
```

The proposed deposit amount is:

```text
D = N + applied change fee                         when paymentOption = FULL
D = round(N × saved depositPercentage / 100)
    + applied change fee                           when paymentOption = DOWNPAYMENT
```

Existing additional charges and financial adjustments remain included in `P`
and in the final remaining-balance calculation. They are not silently removed
or rewritten by an amendment.

The server classifies the approved proposal:

```text
A < D       -> payment-gated amendment
D <= A <= P -> apply amendment; remaining balance = P - A
A > P       -> apply amendment; refund obligation = A - P
```

For a payment-gated amendment:

```text
shortfall = D - A
fullPaymentAmount = P - A
acceptedPaymentAmount = shortfall or fullPaymentAmount
```

The server rejects amounts below the shortfall, amounts between the shortfall
and the full balance, and amounts above the full balance. The customer-facing
contract must present only the two accepted choices.

For an amendment with an excess payment, the refund amount is server-derived.
The client and staff approval request must not be able to reduce or increase
that amount through an arbitrary `agreedRefundAmount` field. Existing
historical requests must remain readable and, if already active, must follow an
explicit legacy compatibility path rather than being silently repriced.

## Request and state lifecycle

### Guest amendment

1. The guest authenticates with the existing booking-management OTP.
2. The guest previews an amendment. The preview evaluates the cutoff and other
   guest-submission blockers and returns whether the request can currently be
   submitted. The guest selects `FULL` or `DOWNPAYMENT` only when eligible.
3. For a cheaper proposal, the guest selects the refund preference:
   `NOW` or `CHECK_IN_DAY`. This preference is stored with the submitted
   request and cannot be changed by staff without a fresh guest proposal.
4. The guest acknowledges the server quote and submits the request. Submission
   repeats the eligibility check because the cutoff may pass after preview.
5. The original booking and its inventory remain unchanged while the request is
   `PENDING`.
6. Staff validates the request. The transaction locks the reservation, change
   key, all relevant day-tour capacity keys, and all old/new accommodation
   unit keys before re-reading price, payment, voucher, and inventory state.
7. If `A >= D`, the amendment applies immediately in the same transaction.
8. If `A < D`, the transaction creates the proposed inventory hold, records the
   payment requirement and immutable deadline, and changes the request to
   `AWAITING_PAYMENT`. The current reservation inventory remains held too.
9. The guest submits either the exact shortfall or full remaining balance
   through a change-specific payment-proof route using the management token.
10. Staff payment review locks the change and reservation again. Approval creates
    the canonical payment and finalizes the amendment atomically. Rejection
    changes the request to `REJECTED` and releases only the proposed hold.
11. If the deadline passes before approved payment, the request changes to
    `EXPIRED` and releases only the proposed hold. The original booking remains
    valid.

### Amendment approval with a refund

1. Staff approves the validated amendment after the server recomputes `A`, `P`,
   and the refund amount.
2. The transaction releases the previous inventory and applies the proposed
   inventory atomically.
3. A `BookingSettlement` records the server-derived refund obligation and the
   saved refund timing.
4. `NOW` means staff immediately records the actual refund through the existing
   refund route with method, external reference when required, reason, and
   evidence.
5. `CHECK_IN_DAY` keeps the settlement outstanding. Check-in readiness returns
   `REFUND_PAYOUT_DUE` until staff records the payout before check-in.
6. Refunds remain linked to the settlement, and corrections use existing void
   flows rather than editing or deleting the refund.

### Cancellation

Cancellation does not use the payment-gated amendment inventory flow.

- A guest cancellation request remains pending until staff approves or declines.
- Approval cancels the reservation, releases its existing scheduled inventory,
  records the server-calculated cancellation settlement, and notifies the guest.
- Decline leaves the reservation and inventory unchanged.
- Staff records any actual refund afterward using the existing settlement-linked
  refund operation.
- Cancellation never creates a new package hold and never automatically issues
  money.

Before accepting a guest cancellation, the service checks the saved booking
check-in time against the cancellation cutoff captured for that request. A
request at or after the cutoff is rejected without changing inventory or
creating a settlement. Approval of an eligible request may occur later, as long
as the reservation is still cancellable and all existing staff-review checks
pass.

### Staff direct changes

Staff direct amendment and cancellation routes use the same authoritative
pricing, payment-threshold, inventory, settlement, and stale-version rules.
They may not bypass payment gating, expiry, check-in blockers, or the database
locks. Staff-created changes must explicitly provide the payment option and,
when applicable, refund timing because there is no guest preview to supply
those choices.

## Data model and migration

Add an additive migration after the existing booking-change migration. Before
writing SQL, inspect `_prisma_migrations`, constraints, affected booking-change
rows, payment submissions, settlements, and unit assignments. Do not assume
that the existing booking-change migration is applied merely because its file
exists.

### Resort settings

Add `bookingChangePaymentWindowMinutes` to `ResortSetting`, settings DTOs,
examples, serializer, update service, and reset/foundation fixtures.

Also add two independently configurable whole-day policies:

- `bookingChangeCutoffDays` — minimum number of days before check-in when an
  amendment request must be submitted;
- `bookingCancellationCutoffDays` — minimum number of days before check-in
  when a cancellation request must be submitted.

Recommended contract behavior:

- values are integers from `0` through a bounded operational maximum such as
  `365`;
- `0` preserves the current behavior and means no additional cutoff;
- the cutoff is calculated from the saved Manila check-in instant, not the
  server's local clock or an untrusted client date;
- at `now >= checkInAt - cutoffDays`, new requests are rejected;
- settings responses expose both values so staff can explain the policy;
- implementation must confirm the production defaults before the migration is
  deployed.

- Proposed database default: `30`.
- Proposed validation range: `1..1440` minutes.
- Do not reuse `checkoutHoldMinutes`; checkout holds and post-review amendment
  payment gates have different operational meanings.
- Save the effective deadline on each payment-gated request so later settings
  changes do not alter an active guest promise.

### Booking changes

Extend `BookingChange` with the smallest explicit lifecycle fields needed for
safe queries and auditability:

- `paymentOption` or an equivalent stored proposal policy value;
- `paymentRequiredAmount`, nullable until a payment-gated approval;
- `paymentFullAmount`, nullable until a payment-gated approval;
- `paymentDueAt`, nullable until a payment-gated approval;
- `cutoffDays`, captured from the applicable setting when the request is
  submitted;
- `cutoffAt`, the server-calculated immutable deadline used to accept the
  request;
- `approvedAt` and `approvedByUserId`, because initial approval and final
  payment approval may be performed by different staff members;
- refund preference and server-derived financial outcome, either as validated
  fields in the existing fee quote JSON or explicit columns if staff queues
  need indexed filtering;
- status support for `AWAITING_PAYMENT` and `EXPIRED`.

Keep `decidedAt` for the final terminal outcome. Do not overwrite the initial
approver identity when the later payment reviewer finalizes the request.

Update the status check constraint, open-request partial index, Prisma model,
DTO enums, examples, response serializers, and reset fixtures. Historical
requests remain terminal under their existing semantics.

### Temporary inventory ownership

Extend `ReservationUnitAssignment` with nullable `bookingChangeId` and update
the owner constraint so exactly one of these owns an assignment:

- reservation requirement;
- booking payment request;
- checkout hold; or
- booking change payment hold.

Add the foreign key, unique `(bookingChangeId, accommodationUnitId)` index,
and any required date/index support. Proposed assignments must preserve the
same date range and `blocksAvailability=true` semantics as normal reservations.

On finalization, create or update the proposed reservation requirements and
transfer the held units without an availability gap. On rejection, expiry, or
withdrawal before finalization, delete only the booking-change-owned
assignments.

Day-tour capacity has no unit rows. Count active, non-expired
`AWAITING_PAYMENT` proposals as temporary capacity holds. During a dual hold,
the current booking and proposed booking both count; finalization releases the
old demand and keeps only the new demand.

### Payment ownership

Add nullable `bookingChangeId` ownership to `PaymentSubmission` and, if needed
for direct staff-recorded payments, to `Payment`. Reuse
`PaymentPurpose.RESERVATION_BALANCE` to avoid introducing a new reporting
category; the booking-change link identifies the reason.

Allow multiple payment attempts for one change, but only one approved payment
can finalize it. Keep evidence ownership mutually exclusive and preserve the
existing private-media boundary.

### Settlements and refunds

Extend `BookingSettlement` with the refund timing/due information required to
enforce `CHECK_IN_DAY` before check-in. Settlement rows remain immutable.
Refund payout rows continue using `PaymentRefund.settlementId`, method,
external reference, reason, timestamp, optional evidence, and existing void
correction behavior.

Do not add a second refund or payment ledger.

## API and contract changes

Update Zod schemas, controllers, Swagger decorators/examples, response
serializers, and frontend handoff together.

### Guest preview/request

Add to the amendment proposal contract:

- `paymentOption: FULL | DOWNPAYMENT`;
- saved `depositPercentage` used for the proposal;
- revised payable amount;
- proposed required downpayment;
- available paid amount;
- payment shortfall, if any;
- full remaining balance option, if any;
- refund amount, if any;
- refund timing choice, if applicable;
- payment-window/deadline fields only after staff creates a payment gate.
- `submissionEligibility.canSubmit`;
- `submissionEligibility.reason` using guest-safe values such as `OPEN`,
  `CUTOFF_PASSED`, `ALREADY_REQUESTED`, `CHECKED_IN`, or `NOT_ELIGIBLE`;
- `submissionEligibility.cutoffAt`, when a cutoff applies;
- `submissionEligibility.serverNow`, so the frontend can show a countdown
  without trusting the device clock.

The preview must return this eligibility even when `canSubmit` is `false`, so
the guest can understand that the request window is closed before attempting
submission. The frontend should disable or hide the submit action when false,
but the backend must always recheck it at submission time.

Retire or rename `maximumRefund` if it can be mistaken for the final refund.
The response must distinguish the server-derived refund from the amount needed
to approve the amendment.

Cancellation preview/request responses should expose the applicable cancellation
cutoff and deadline in the same `submissionEligibility` shape. A rejected late
request must use a stable error code such as `BOOKING_CHANGE_CUTOFF_PASSED` or
`BOOKING_CANCELLATION_CUTOFF_PASSED`, without exposing internal policy data.

### Staff review/approval

Keep internal reasons, guest messages, waiver permissions, idempotency, and
stale-version protection. Replace arbitrary amendment refund input with the
server-calculated outcome. Staff approval responses must expose:

- current request status;
- whether the proposal was applied or is awaiting payment;
- payment amount required and deadline;
- current/proposed inventory hold state;
- remaining balance after approval;
- refund amount and refund timing when applicable.

### Change-specific payment proof

Add a public route under booking management rather than overloading the generic
reservation balance-proof route. It must:

- require the short-lived management token;
- accept only the saved pending change;
- reject expired, rejected, superseded, withdrawn, or already-finalized changes;
- accept only the exact shortfall or full remaining balance;
- require external references and private evidence according to the existing
  payment-proof rules;
- retain idempotency and generic public errors; and
- expose only guest-safe status and deadline information.

Extend the existing staff payment-submission approval/rejection route to
recognize a linked booking change. Approval must create the payment and
finalize the amendment in one transaction. Rejection must release the proposed
hold and mark the change `REJECTED`.

### Cancellation

Keep cancellation approval/decline contracts separate from amendment payment
options. The approved cancellation response may expose the settlement/refund
obligation, but actual payout remains an explicit staff refund action.

## Service and concurrency design

### Financial quote ownership

Centralize amendment classification in one service-owned function used by
preview, guest submission validation, staff approval, payment-proof approval,
and direct staff changes. It must re-read current financial rows inside the
transaction and never trust client-supplied totals.

Centralize cutoff evaluation alongside that classification. Guest submission
must calculate and persist the applicable `cutoffDays` and `cutoffAt` under the
reservation/request lock. For date-changing amendments, use the earlier of the
current booking check-in and proposed check-in deadlines so moving a booking to
a nearer date cannot bypass the cutoff. Reuse the same evaluator for staff
direct actions and cancellation requests.

The existing payment summary remains authoritative for `A`; the amendment
quote must subtract active refunds and outstanding settlement obligations once,
then append only the new approved fee.

### Lock order

Use one deterministic order for all amendment/payment paths:

1. reservation advisory lock;
2. booking-change idempotency/decision lock;
3. sorted day-tour capacity advisory locks;
4. sorted old and proposed accommodation-unit advisory locks;
5. row reads/revalidation;
6. writes, audit, and notification outbox records.

Payment approval, payment rejection, expiry cleanup, direct amendment, guest
withdrawal, cancellation, and inventory reassignment must use compatible locks.
No path may apply a new proposal after its booking version, payment deadline,
payment status, or inventory state becomes stale.

### Expiry

Add a transaction-safe expiry/release method following the existing checkout-hold
cleanup pattern. Call it before relevant booking-management, payment-review,
availability, and staff reservation operations. Expired holds must not count in
availability even if lazy cleanup has not yet deleted their rows.

A 60-second background worker now complements the lazy transaction cleanup;
lazy cleanup remains the correctness path when a worker is unavailable.

### Check-in readiness

Extend `ReservationStaysService` so check-in is blocked by:

- `AWAITING_PAYMENT` booking changes;
- `EXPIRED` is not a blocker because it is terminal and the original booking is
  restored;
- outstanding `CHECK_IN_DAY` refund settlement due before arrival;
- existing payment, occupant, assignment, occupancy, housekeeping, and rental
  blockers.

Check-out continues to require zero reservation balance and zero outstanding
refund obligation, preserving existing rental blockers.

## Notifications, audit, and privacy

Add guest-safe notification events for:

- amendment approved and payment required;
- payment deadline reminder or payment window expiry;
- payment proof accepted and amendment finalized;
- payment proof rejected and proposed inventory released;
- amendment refund obligation recorded;
- refund payout recorded; and
- cancellation approved or declined;
- amendment or cancellation rejected because its cutoff passed.

Notifications must not expose payment tokens, evidence URLs, internal reasons,
provider IDs, idempotency fingerprints, or authorization data. The guest sees
the payment amount, deadline, status, remaining balance, and refund status only.

Audit the initial staff approval, hold creation, payment submission,
payment-proof approval/rejection, finalization, expiry, refund recording,
refund void, cancellation approval/decline, and inventory release. Financial
audit details use decimal strings and safe references only.

## Permissions

Reuse existing permissions unless implementation proves a separate authority is
needed:

- `reservations:review_requests` — staff review and approval;
- `reservations:amend` — direct amendments and payment-gated hold management;
- `reservations:cancel` — direct cancellation;
- `payments:review` — payment-proof approval/rejection;
- `payments:refund` — actual refund payout;
- `payments:void` — correction of incorrect payment/refund entries; and
- `booking-fees:waive` — existing fee waiver authority.

Payment review must not allow a reviewer to alter the stored amendment proposal
or refund timing. It may only approve/reject the submitted payment and trigger
the server-owned finalization.

## Implementation milestones

### Milestone 0 — Compatibility and contract freeze

Inspect the current source, generated Prisma client, OpenAPI examples, tests,
existing booking-change migration metadata, and disposable database identity.
Confirm whether the existing booking-change migration is applied and whether
any booking changes or payment submissions exist in the target development
database.

Exit:

- no production or unknown database is touched;
- migration state and historical-row compatibility path are documented;
- default payment window is confirmed as 30 minutes or changed before coding;
- amendment and cancellation cutoff defaults, range, and exact boundary
  semantics are confirmed before coding;
- current worktree edits remain untouched outside this plan.

### Milestone 1 — Financial quote and guest choices

Update the snapshot policy and amendment quote to use saved
`depositPercentage`, guest-selected `paymentOption`, change-fee inclusion,
shortfall/full-payment options, remaining balance, refund amount, and refund
timing. Add cutoff eligibility and guest-safe deadline fields. Remove arbitrary
new-flow refund amounts from amendment approval.

Part 2 has implemented the saved percentage/payment-option quote, exposed the
accepted payment amounts, preserved the chosen policy on no-shortfall applies,
and blocked shortfall applies until the payment-gated workflow exists.

Update DTOs, examples, Swagger, unit tests, and legacy-request parsing.

Exit: focused money tests prove all three amount branches, fee inclusion,
decimal rounding, saved-percentage behavior, full/shortfall payment choices,
no double-counting of refunds or prior settlements, and preview responses expose
submission eligibility before the guest sends a request.

### Milestone 2 — Schema, settings, and migration

Add the settings fields, booking-change states/fields, immutable cutoff metadata,
payment ownership, settlement timing, and temporary assignment ownership. Add
guarded constraints, indexes, foreign keys, and additive migration SQL.
Regenerate Prisma.

Part 1 has completed the settings fields, additive cutoff migration, and
Prisma regeneration. The booking-change lifecycle and request-level cutoff
metadata are now represented in the schema. The migration has not been applied
to a database yet.

Exit: Prisma validation/generation pass; migration SQL is reviewed for
preservation, rollback/recovery notes, owner constraints, status constraints,
and historical rows; no migration is deployed by this milestone.

### Milestone 3 — Dual inventory holds and expiry

Implement proposed accommodation assignments, day-tour capacity holds, lock
ordering, stale revalidation, payment-window expiry, rejection release, and
atomic transfer from proposed hold to reservation inventory.

Part 4, Part 5, and Part 6 are implemented locally, including the
change-owned payment-proof route, atomic finalization/rejection, and expiry
worker/lazy cleanup.

Exit: focused database tests prove two concurrent amendments cannot claim the
same unit/capacity, old and new inventory coexist during the gate, expiry and
rejection release only temporary holds, and finalization leaves exactly one
active reservation allocation. Cutoff tests prove requests at the exact
boundary cannot be submitted and that previously submitted eligible requests
retain their saved deadline.

### Milestone 4 — Payment-gated finalization

Add the management-token payment-proof route and link submissions/payments to
the change. Extend payment review so approved proof finalizes the amendment;
rejected proof releases the proposed hold and denies the request. Preserve
idempotency across repeated payment approval, rejection, expiry, and concurrent
requests.

Implemented locally; live database concurrency and deployed HTTP proof remain
rollout verification gates.

Exit: HTTP and service tests prove exact shortfall/full payment acceptance,
over/underpayment rejection, deadline enforcement, payment-review permissions,
guest-safe responses, and no duplicate payment or amendment.

### Milestone 5 — Refund timing, cancellations, and check-in

Persist refund timing, connect settlement obligations to the existing refund
ledger, enforce the check-in-day refund blocker, and keep cancellation approval
separate from actual refund payout. Update refund evidence, void, audit,
notification, and stay-readiness coverage.

Part 7 is implemented locally. `NOW` remains an explicit staff payout through
the existing refund ledger; `CHECK_IN_DAY` stores a server deadline, rejects an
early payout, and blocks check-in while the obligation is outstanding.

Exit: tests prove immediate and check-in-day refund workflows, required payout
before check-in, refund evidence/reference validation, refund void restoration,
cancellation approval/decline, cutoff enforcement, and no automatic payout.

### Milestone 6 — Contract handoff and verification

Update frontend integration documentation, Swagger examples, notification
copy, settings documentation, reset fixtures, test accounts only where needed,
and API contract tests.
Record the new setting and guest/staff workflow for the admin and customer
frontends.

The local contract handoff is implemented: booking-management examples are
parsed by focused DTO tests, Swagger exposes refund timing choices, and the
frontend guide documents cutoff/payment-window behavior. Live database and
end-to-end gates pass; deployment alignment remains separate.

Latest local proof: lint, build, diff checks, and the full Jest suite pass
(92 suites, 1,023 tests). On the supported Node 24 runtime, the
booking-management E2E suite passes 24 tests and the adjacent payment,
booking-payment, stay-readiness, and Swagger suites pass 34 tests. The default
Node 20 runtime still exits with code 139 before reporting results and is
outside the repository's declared Node 22–24 engine range.

Disposable database proof on 2026-10-30: all four additive migrations applied
successfully, Prisma reports the schema is up to date, the migration columns,
enum values, foreign keys, indexes, and owner/settings constraints were
verified, and the guarded reset/reseed completed under Node 24. The reset
reported 11 reservations, 2 booking changes, 1 settlement, and 1 booking
change preview. The disposable concurrency verifier also passed the owner
constraint, concurrent overlapping proposed-assignment exclusion, and
concurrent open-booking-change uniqueness checks.

Deployment health verification on 2026-10-30 passed both liveness and database
readiness. The configured deployment's OpenAPI returned HTTP 200, but it does
not yet expose the new booking-change payment-submission route, so deployment
source/migration alignment and feature activation remain pending. The local
`.env` currently sets `BOOKING_CHANGES_ENABLED=true`; treat that as a local
development setting only until the deployed contract is updated and rollout
prerequisites are confirmed. The new fail-closed deployment verifier reproduces
this blocker with the missing `POST /api/v1/public/booking-management/requests/{changeId}/payment-submissions`
route.

Run the proportionate verification matrix below. Keep frontend implementation,
live email/media delivery, live payment providers, and production migration
rollout separate from local proof.

Exit: source, Prisma schema/migration, DTOs, OpenAPI, tests, reset fixtures,
notifications, and frontend handoff describe the same behavior.

## Verification matrix

### Financial behavior

- saved booking `depositPercentage` is used after settings change;
- guest can select `FULL` or `DOWNPAYMENT`;
- change fee is included in `D`;
- exact shortfall and full remaining balance are accepted;
- amounts below shortfall, between accepted choices, or above full balance are
  rejected;
- remaining balance is `max(P - A, 0)` after approval;
- refund amount is `max(A - P, 0)` and cannot be client-supplied;
- refunds and prior settlement obligations are counted exactly once;
- all money remains decimal strings and PostgreSQL decimals.

### Cutoff behavior

- amendment and cancellation cutoffs are independently configurable;
- negative, fractional, or out-of-range setting values are rejected;
- `0` means no additional cutoff and preserves existing pre-check-in behavior;
- the saved Manila check-in instant is the time authority;
- amendment and cancellation previews return `canSubmit`, a guest-safe reason,
  `cutoffAt`, and server time before the guest submits;
- the frontend does not rely on its device clock or preview alone;
- preview returns `canSubmit=false` after the cutoff and the submit race is
  rejected if the cutoff passes between preview and submission;
- requests at or after the exact cutoff are rejected before inventory, payment,
  or settlement work;
- eligible requests retain their captured cutoff after a settings update;
- date-changing amendments cannot bypass the cutoff by moving the proposed stay
  to a later date;
- staff direct actions use the same evaluator at action time;
- cutoff rejection does not release existing booking inventory or create a
  financial record.

### Inventory and concurrency

- preview and guest submission never hold inventory;
- payment-gated approval revalidates price, package status, voucher, capacity,
  assignments, and booking version;
- current and proposed accommodation assignments coexist during payment;
- current and proposed day-tour capacity are both counted during payment;
- another booking cannot claim proposed units or capacity;
- rejected and expired gates release only proposed inventory;
- finalization releases old inventory and leaves only the new allocation;
- concurrent finalization is idempotent and cannot duplicate requirements,
  payments, settlements, or revisions.

### Payment gate

- deadline comes from the saved setting at approval time;
- later setting updates do not extend an existing gate;
- expired gates become `EXPIRED` and preserve the original booking;
- payment proof requires the management token and correct change ownership;
- payment approval finalizes only one eligible change;
- payment rejection marks the change `REJECTED` and releases the hold;
- stale, withdrawn, superseded, or already-finalized changes cannot receive
  payment.

### Cutoff policy

- amendment and cancellation cutoffs are independently configurable;
- negative, fractional, or out-of-range setting values are rejected;
- `0` means no additional cutoff and preserves existing pre-check-in behavior;
- the saved Manila check-in instant is the time authority;
- requests at or after the exact cutoff are rejected before inventory, payment,
  or settlement work;
- eligible requests retain their captured cutoff after a settings update;
- date-changing amendments cannot bypass the cutoff by moving the proposed stay
  to a later date;
- staff direct actions use the same evaluator at action time;
- cutoff rejection does not release existing booking inventory or create a
  financial record.

### Refund and cancellation

- immediate refund uses the existing refund ledger and evidence rules;
- check-in-day refund remains outstanding until payout is recorded;
- check-in is blocked until a due refund is recorded;
- refund payout method/reference/evidence validation is enforced;
- refund void restores the settlement obligation without editing history;
- cancellation approval releases inventory but does not create an automatic
  refund payout;
- cancellation decline leaves the reservation unchanged.

### Security and contract

- guest responses omit internal reasons, staff IDs, tokens, evidence URLs,
  provider IDs, and fingerprints;
- staff permissions remain separated between request review, amendment,
  cancellation, payment review, and refund payout;
- idempotency fingerprints cannot be reused across reservations or changes;
- OpenAPI, Zod, examples, serializers, and frontend handoff agree;
- audit/outbox writes roll back with the business transaction where required.

### Commands

Run proportionately after each milestone and fully at completion:

```text
npx prisma validate
npx prisma generate
npm run lint
npm test
npm run build
npm run test:e2e
git diff --check

# against an explicitly verified disposable development target
TEST_DATABASE_RESET_TARGET=<verified-target> node scripts/verify-booking-change-database.mjs --development
npm run verify:booking-change-deployment
```

Run migration, owner-constraint, exclusion, and concurrency checks only against
an explicitly verified disposable development/test database. Do not run the
reset script, migration deployment, or production rollout without separate
authorization and database identity confirmation.

## Rollout and recovery

- Keep `BOOKING_CHANGES_ENABLED=false` while the migration and verification are
  incomplete.
- Apply the additive migration only after inspecting migration metadata and
  confirming the target database is disposable or explicitly authorized.
- Deploy source and migration together; do not enable the gate against an old
  schema.
- Enable the workflow only after email delivery/capture, notification worker,
  payment-review routes, and frontend contract consumers are ready.
- Recheck the exact deployed route, schema contract, and deployment revision
  after activation.
- If payment-gated finalization fails, the transaction must leave the original
  booking active and release no current inventory. Recover temporary holds with
  the expiry/reconciliation path; never manually edit financial history.

## Non-goals and deferred work

- No online payment gateway, webhook, or automatic bank payout.
- No new payment or refund ledger.
- No booking amendments after check-in.
- No change to equipment-rental money or rental lifecycle.
- No automatic refund execution; staff still records the actual payout.
- No generic scheduler/worker unless lazy expiry proves insufficient.
- No speculative new permissions while existing permission boundaries suffice.
- No frontend implementation in this backend milestone; only contract,
  notification, and integration-guide support.

## Definition of done

This plan is complete only when the approved behavior is implemented across
schema, migration, services, controllers, DTOs, OpenAPI, settings, payments,
inventory, check-in readiness, refunds, audit, notifications, tests, reset
fixtures, and frontend handoff; focused and full verification results are
recorded; the feature flag and rollout prerequisites are documented; and the
implementation record is moved to `docs/plans/archives/` with
`docs/plans/current.md` returning to a short active-state pointer.
