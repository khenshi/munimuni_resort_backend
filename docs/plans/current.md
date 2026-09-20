# Current Plan: Frontend Cutover and Non-Production Rollout Readiness

**Status:** Active. Resumed on 2026-09-20 after the verified completion of
Milestone 17 booking extras.

**Last updated:** 2026-09-20

## Goal

Coordinate frontend adoption of the implemented payment-first booking, booking
extras, stay, and equipment-rental contracts, then validate the combined system
against a non-production target. Production deployment and production data
changes remain separately authorized.

## Current foundation

- Backend milestones 1–17 are implemented and verified.
- The canonical frontend contract is
  [`docs/frontend-integration-guide.md`](../frontend-integration-guide.md).
- The isolated Docker test target passes all 29 migrations with no schema drift,
  393 unit tests, and 132 route E2E tests.
- Booking extras cover catalog management, authoritative pricing, immutable
  snapshots, and saved early-check-in schedules.

## Frontend cutover checks

- Use quote → combined checkout/payment-proof submission → review. Retired
  unpaid creation routes continue to return `410`.
- Discover active extras by package type, submit only IDs and permitted
  quantities, and render authoritative lines plus `extrasSubtotal`.
- Keep idempotency keys stable only for identical retries. Changed booking,
  extras, amount, or proof requires a new key and quote.
- Support every payment-review state without promising inventory during
  reconciliation.
- Support saved Manila schedules, occupants, assignments, stay readiness,
  overdue stays, and independent rental blockers.
- Preserve decimal strings, secure refresh cookies, private proof URL expiry,
  permission-aware controls, and explicit error handling.

## Non-production verification

- Apply ordered migrations to an approved non-production target using its
  direct migration URL. Never use demo seed data against production.
- Exercise real PostgreSQL capacity, review holds/approval, reservation extras,
  occupancy, shared locks, rental inventory, retries, and checkout races.
- Verify catalog edits cannot rewrite snapshots and early check-in uses the
  saved effective schedule.
- Verify private media, permissions, historical version 1/2 snapshots, current
  version 3 snapshots, and retry behavior.
- Deploy compatible frontend changes before or with backend cutover and monitor
  authentication, validation, rate-limit, conflict, retired-route, and
  readiness errors.

## Explicitly deferred

- Production deployment, migrations, or data changes.
- Payment gateways, notifications, offline sync, HR/payroll, maintenance, and
  reporting.
- Scarce-inventory extras, quotas, coupons, tax/service-charge automation, and
  post-booking extra adjustments or refunds.

## Completion rule

Record the non-production target, migration result, end-to-end findings,
remaining rollout risks, and frontend approval. Archive this plan only after
the owner approves the cutover/readiness result.
