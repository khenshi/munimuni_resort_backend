# Milestone 14 Plan: Reservation Deposits and Payment Proofs

## Status

Completed on 2026-08-28. The implementation summary is in
[`docs/completed/14-reservation-deposits-and-payment-proofs.md`](../completed/14-reservation-deposits-and-payment-proofs.md).
This plan remains the decision history and must be updated when an approved
reservation or payment rule changes.

## Goal

Require a 50% verified deposit before confirmation, give pending bookings a
24-hour payment window, accept temporary customer payment-proof submissions
for staff review, and automatically assign simple matching accommodation units
when an overnight reservation becomes confirmable.

## Reservation lifecycle

New reservations snapshot these values:

- `depositPercentage = 50`
- `requiredDepositAmount = totalAmount * 50%`, rounded to centavos
- `paymentDeadline = createdAt + 24 hours`

The snapshot prevents later policy changes from rewriting existing bookings.
The initial percentage and window are configuration values, while the stored
values remain authoritative for each reservation.

Add `EXPIRED` as a terminal reservation status:

```text
PENDING -> CONFIRMED | REJECTED | CANCELLED | EXPIRED
CONFIRMED -> CANCELLED
REJECTED | CANCELLED | EXPIRED -> terminal
```

A pending reservation remains confirmable when active net payments reach its
stored required deposit. Recording a verified payment should evaluate this
rule automatically; payment state and reservation state remain separate.

Expired pending reservations do not block day-tour or accommodation capacity.
The first version enforces this in availability queries and expires stale rows
during relevant reservation operations. A dedicated always-on scheduler is
deferred until hosting requirements justify it.

## Proof review model

`PaymentSubmission` represents an unverified customer claim, never verified
money. It stores:

- reservation owner
- claimed amount and controlled payment method
- optional external reference
- exactly one private proof image and provider metadata
- `PENDING`, `APPROVED`, or `REJECTED` review status
- submit/review timestamps and reviewing staff
- rejection reason when rejected
- resulting verified payment when approved
- optional idempotency key and request fingerprint

Approval and payment creation happen in one locked transaction. Rejection does
not create a payment. Approved or rejected submissions are immutable.

Proof submitted before the deadline pauses automatic expiration while it is
pending review. Approval creates a verified payment and evaluates the deposit.
If a proof is rejected after the deadline, the reservation becomes eligible to
expire unless authorized staff first extend its deadline.

## Private-media boundary

Payment proofs must not reuse public gallery URLs. Upload them using
Cloudinary authenticated/private delivery, store provider identifiers and
validated image metadata, and generate short-lived signed access for the
submitting customer or staff with `payments:review`.

Never expose provider credentials or a permanent public proof URL. Strip image
metadata, validate decoded JPEG/PNG/WebP content, limit file size, and attempt
provider cleanup if database persistence fails.

## Confirmation and automatic assignment

When verified net payments reach `requiredDepositAmount`:

1. Lock the reservation.
2. Recalculate the active payment total.
3. For overnight requirements, select active, non-overlapping units ordered by
   unit code.
4. Lock selected units and recheck overlap.
5. Create the required assignments.
6. Change the reservation to `CONFIRMED` and record `confirmedAt`.

Existing manual assignments are retained when valid; only missing quantities
are filled. Staff can still replace assignments through the existing route.
Day-tour reservations skip assignment. If enough physical units cannot be
assigned, keep the reservation `PENDING`, retain the verified payment, and
return/report an operational conflict for staff follow-up.

## Permissions

Add `payments:review` to view private submissions and approve/reject them.
Grant it by default to Superadmin, Admin, and Manager, but not Front Desk.
Existing payment permissions continue to control verified ledger actions.

## Proposed routes

All paths are relative to `/api/v1`.

| Access | Method | Route                                      | Purpose                      |
| ------ | ------ | ------------------------------------------ | ---------------------------- |
| Public | `POST` | `/public/reservations/payment-submissions` | Submit one private proof     |
| Public | `POST` | `/public/reservations/payment-submissions/lookup` | List own submissions |
| Staff  | `GET`  | `/payment-submissions`                     | Review queue                 |
| Staff  | `GET`  | `/payment-submissions/:id`                 | Submission details/proof     |
| Staff  | `POST` | `/payment-submissions/:id/approve`         | Verify and create payment    |
| Staff  | `POST` | `/payment-submissions/:id/reject`          | Reject with a reason         |
| Staff  | `POST` | `/reservations/:id/payment-deadline`       | Extend a pending deadline    |

Public proof uses booking reference plus contact email and receives generic
not-found errors. Upload and lookup receive strict per-client throttling.

## Incremental implementation and commit boundaries

### Part 1: Persistence and lifecycle foundation

- Add deposit/deadline snapshots, lifecycle timestamps, and `EXPIRED`.
- Add payment-submission persistence, integrity constraints, and review
  permission.
- Add environment defaults and migration/seed tests.

Suggested commit:

```text
feat(reservations): add deposit and proof persistence
```

### Part 2: Deposit and expiration behavior

- Snapshot deposit/deadline during booking creation.
- Expose deposit/deadline details in public and staff responses.
- Exclude expired unpaid holds from capacity and lazily transition stale rows.
- Add extension workflow, auditing, Swagger, and tests.

Suggested commit:

```text
feat(reservations): enforce deposit deadlines
```

### Part 3: Private customer proof submission

- Add authenticated/private media storage support.
- Add public submit/lookup routes with proof-of-booking checks and throttling.
- Add validation, idempotency, cleanup, privacy, Swagger, and tests.

Suggested commit:

```text
feat(payments): accept private payment proofs
```

### Part 4: Staff proof review

- Add review queue/detail and approve/reject actions.
- Create verified payments atomically on approval.
- Enforce immutable reviews, authority, concurrency, and audit rules.

Suggested commit:

```text
feat(payments): add payment proof review
```

### Part 5: Deposit confirmation and automatic assignment

- Evaluate confirmation after every verified payment mutation.
- Fill missing overnight assignments with a deterministic simple strategy.
- Confirm only after successful assignment; retain staff override routes.
- Add concurrency, conflict, audit, Swagger, and end-to-end tests.

Suggested commit:

```text
feat(reservations): automate deposit confirmation
```

### Part 6: Documentation and hardening

- Update frontend, routes, deployment, and completed milestone documentation.
- Run Prisma, migration, unit/e2e, lint, build, Swagger, and deployment checks.

Suggested commit:

```text
docs(reservations): complete deposit workflow
```

Stop after each part for review and commit.

## Deferred work

- Online payment gateway checkout and verified webhooks
- Deposit policies configurable through an admin UI
- Automated reminders and notifications
- Customer accounts
- Dedicated background scheduler/worker
- Assignment preferences or optimization
- Proof retention and archival automation

## Decision log

- 2026-08-28: Require a stored 50% deposit snapshot for confirmation.
- 2026-08-28: Use a 24-hour pending-payment window.
- 2026-08-28: Keep unverified proofs separate from the payment ledger.
- 2026-08-28: Pause expiration for proofs submitted on time and under review.
- 2026-08-28: Use private authenticated media for payment proofs.
- 2026-08-28: Assign units deterministically at deposit confirmation while
  preserving staff overrides.
