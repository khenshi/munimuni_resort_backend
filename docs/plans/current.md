# Current Plan: Non-Production Rollout Readiness

**Status:** Active. Frontend contract integration is complete through Milestone
17; remaining work is non-production validation and coordinated rollout.

**Last updated:** 2026-09-20

## Goal

Validate the implemented payment-first booking, booking extras, stay, and
equipment-rental contracts against an approved non-production target, then
record rollout findings and risks. Production deployment and production data
changes remain separately authorized.

## Current foundation

- Backend milestones 1–17 are implemented and verified.
- The canonical frontend contract is
  [`docs/frontend-integration-guide.md`](../frontend-integration-guide.md).
- Frontend contract integration for Milestones 1–16 was already complete;
  Milestone 17 booking extras was the only remaining frontend integration and
  is now documented in the guide.
- The isolated Docker test target passes all 29 migrations with no schema drift,
  393 unit tests, and 132 route E2E tests.
- Booking extras cover catalog management, authoritative pricing, immutable
  snapshots, and saved early-check-in schedules.

## Frontend contract handoff (complete)

- The frontend uses quote → combined checkout/payment-proof submission → review;
  retired unpaid creation routes continue to return `410`.
- It discovers active extras by package type, submits only IDs and permitted
  quantities, and renders authoritative lines plus `extrasSubtotal`.
- It keeps idempotency keys stable only for identical retries. Changed booking,
  extras, amount, or proof requires a new key and quote.
- It supports every payment-review state without promising inventory during
  reconciliation.
- It supports saved Manila schedules, occupants, assignments, stay readiness,
  overdue stays, and independent rental blockers.
- It preserves decimal strings, secure refresh cookies, private proof URL expiry,
  permission-aware controls, and explicit error handling.

## Remaining non-production verification

- Apply ordered migrations to an approved non-production target using its
  direct migration URL. Never use demo seed data against production.
- Exercise real PostgreSQL capacity, review holds/approval, reservation extras,
  occupancy, shared locks, rental inventory, retries, and checkout races.
- Verify catalog edits cannot rewrite snapshots and early check-in uses the
  saved effective schedule.
- Verify private media, permissions, historical version 1/2 snapshots, current
  version 3 snapshots, and retry behavior.
- Coordinate the compatible frontend/backend release and monitor
  authentication, validation, rate-limit, conflict, retired-route, and
  readiness errors.

## Explicitly deferred

- Production deployment, migrations, or data changes.
- Payment gateways, notifications, offline sync, HR/payroll, maintenance, and
  reporting.
- Scarce-inventory extras, quotas, coupons, tax/service-charge automation, and
  post-booking extra adjustments or refunds.

## Completion rule

Record the non-production target, migration result, end-to-end findings, and
remaining rollout risks. The frontend contract is already complete; archive this
plan after the owner approves the non-production rollout/readiness result.
