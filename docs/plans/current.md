# Current Plan: Frontend Cutover and Rollout Readiness

**Status:** Backend implementation is complete through Milestone 16. The
active work is coordinated frontend cutover and non-production rollout
readiness.

**Last updated:** 2026-09-19

## Current state

- Payment-first booking requests, proof review holds, stay lifecycle actions,
  overdue queues, and on-site equipment rentals are implemented and documented.
- The canonical frontend contract is
  [`docs/frontend-integration-guide.md`](../frontend-integration-guide.md).
- The development database has the approved payment-first, stay, and rental
  migrations applied as of 2026-09-13. Production rollout is separate and has
  not been authorized by that work.
- The backend has passed the recorded repository unit, E2E, lint, build, and
  live rental verification checks. Real-target booking/stay/rental concurrency
  verification remains a release-readiness activity.

## Objectives

1. Coordinate the frontend cutover to the current payment-first booking flow.
2. Verify staff stay operations against the saved Manila schedule, complete
   guest lists, physical occupancy, payment, and rental blockers.
3. Verify the frontend equipment-rental workflow: checked-in eligibility,
   paid issuance, queues, returns, assessed charges, payments, voids, and
   prepaid timed extensions.
4. Validate the current contract against a non-production deployed target,
   including ordered migrations, permissions, retries, private proof access,
   and conflict handling.
5. Record release findings here, then archive this plan only after the owner
   approves the cutover/readiness outcome and a replacement current plan exists.

## Required frontend checks

- New bookings use quote → combined checkout/payment-proof submission → review
  state. Do not call the retired unpaid creation routes; they return `410`.
- Keep idempotency keys stable for identical retries and generate a new key for
  changed payloads. Treat availability and readiness as advisory until the
  transactional action succeeds.
- Support `PENDING_REVIEW`, `REQUIRES_RECONCILIATION`, `APPROVED`, and `REJECTED`
  payment-request states without promising inventory for reconciliation cases.
- Support complete occupants before check-in, active-stay guest corrections,
  and the independent rental blockers before check-out.
- Preserve decimal money strings, `Asia/Manila` schedule values, refresh-cookie
  behavior, permission-aware actions, and explicit `400/401/403/409/410/429/503`
  handling.

See the frontend guide for exact routes and request/response behavior. Do not
copy historical transition notes from the archive into new implementation work
without checking them against current Swagger.

## Release verification

- Apply the ordered migrations to a non-production target with the appropriate
  direct migration URL; do not use demo seed data in production.
- Exercise booking overlap/capacity, payment-request submission/approval,
  occupancy uniqueness, shared reservation locks, rental issuance/returns/
  extensions, inventory edits, idempotent retries, and checkout races against
  real PostgreSQL.
- Verify default and custom Manila stay/rental clocks, saved schedule snapshots,
  full-payment amounts, private proof expiry, permission differences, and
  historical reservation/proof/balance readability.
- Deploy frontend changes before or with backend cutover, then monitor conflict,
  authentication, validation, rate-limit, retired-route, and readiness errors.

## Explicitly deferred

- Automated reconciliation resolution, refunds or alternative booking
  substitution for conflicted payment requests.
- Payment-gateway automation, notifications, offline synchronization, and
  production deployment/data changes unless separately authorized.

## Completion rule

When the owner approves the cutover and rollout-readiness result, record the
verification outcome in the relevant frontend/completion documentation, move
this plan to [`archives/`](./archives/), and create a new `current.md` only if
another active plan exists.
