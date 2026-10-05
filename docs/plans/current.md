# Revenue, Completed Sales, and Guest Booking Fees — Current State

**Updated:** 2026-10-05
**Status:** Backend implementation and local verification complete; deployment
and frontend rollout are pending separately.

The completed plan and implementation evidence are archived in
[Revenue, sales and guest fees](./archives/2026-10-05-revenue-sales-guest-fees.md).
The [frontend integration guide](../frontend-integration-guide.md) defines the
current API handoff.

## Implemented

Guest fees are configurable fixed PHP amounts, defaulting to 0.00, disclosed
before choosing an action and explicitly acknowledged with a saved quote.
Only approved guest requests are charged; direct staff actions are fee-free.
Admin/Superadmin defaults include the dedicated reason-required waiver permission.
Cancellation retention is capped at refundable funds, and change fees affect
revised charges for all price directions. Legacy submitted requests keep their
original terms.

Finance, Admin and Superadmin can view cash summaries, Manila daily/monthly
trends, paginated receipts/refunds including voids, and separate completed sales.
Voids restate cash totals but preserve checkout sales snapshots. New refund
records are blocked after checkout; agreed unpaid payouts block checkout.
Rental correction voids remain allowed after checkout.

## Verification

Lint and build passed. Unit tests: 729 passed across 69 suites. HTTP tests:
242 passed across 33 suites. All 45 migrations and real report SQL/constraints
passed against explicitly approved disposable PostgreSQL databases. No resort
DB migration, provider action, commit or push was performed.

## Next work

Reservation-list rollout blocker: `20261004000000_booking_changes` rejected
valid submission-only payment evidence when adding refund ownership. Its owner
constraint now preserves `payment_submission_id` alongside payment/request
ownership and keeps refund ownership exclusive. PostgreSQL regression coverage
in `tests/payment-evidence-owner.test.mjs` reproduces the original failure,
preserves existing evidence, and checks all 16 ownership combinations.
The user-authorized development/test Neon database was inspected and recovered
by completing only the missing migration statements under transaction locks,
then resolving the failed migration as applied and deploying the remaining
migration. All 45 migrations applied; all 12 evidence rows were unchanged and
7 initial booking revision snapshots were created. A private recovery snapshot
was saved outside the repository. The three reported reservation-list queries
and pending payment-submission listing passed real service/database reads and
response-schema validation. Expiration mutations and media signing were excluded
from that read-only verification; authenticated frontend HTTP verification is
still pending. Lint, build and all 729 unit tests passed; both PostgreSQL
regression tests passed. This recovery does not establish production rollout.
See [booking-changes recovery](../database-recovery/booking-changes-owner-check.md).

Coordinate the frontend fee acknowledgement and report screens with the additive
migration/backend release. Confirm rental backfill, effective Finance grants,
and any historical completed-stay refund obligations before rollout. Keep
sales' legacy-missing-snapshot count visible. Configure fees through settings;
review representative query plans before adding reporting indexes. Deployment,
production checks and frontend implementation need separate authorization.
