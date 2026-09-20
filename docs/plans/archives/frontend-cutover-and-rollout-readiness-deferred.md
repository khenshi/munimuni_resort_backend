# Deferred Plan: Frontend Cutover and Rollout Readiness

**Status:** Deferred on 2026-09-19 while the frontend team completes its
current work. This remains release work, but it is not the active backend
milestone.

The deferred work is to coordinate the frontend cutover to the implemented
payment-first booking, stay, and equipment-rental contracts, then validate the
combined system against a non-production PostgreSQL target. The canonical
frontend contract remains
[`docs/frontend-integration-guide.md`](../../frontend-integration-guide.md).

When this work resumes, verify:

- quote -> combined checkout/payment-proof submission -> review, including
  stable idempotency keys and the retired unpaid creation routes returning
  `410`;
- payment-request review and reconciliation states without promising inventory
  when a conflict exists;
- guest registration, assignment, check-in, overdue stay, check-out, and rental
  blockers against saved Manila schedules;
- rental issuance, return, charges, payment corrections, and extensions;
- ordered migrations, permissions, retries, private proof access, conflict
  handling, and historical record readability on a non-production target; and
- monitoring for validation, authentication, rate-limit, readiness, conflict,
  and retired-route failures during rollout.

Production deployment and production data changes remain separately
authorized. Resume this work only after the booking-extras milestone and the
frontend team's prerequisite work are complete, unless the owner reprioritizes
it.
