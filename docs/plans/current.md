# Current Plan: MuniMuni Resort Management API

**Status:** Booking-safe unit deactivation backend completed and locally verified. Housekeeping and deactivation frontend rollout remain pending.

**Last updated:** 2026-10-02

## Booking-safe physical unit deactivation

The backend-only preview and atomic confirmation flow is implemented on the
existing branch, with no migrations. Source/replacement assignments, current
occupancy, payment-review holds and existing catalog capacity are protected.
Booking selection rereads ACTIVE status after unit locks. The API and frontend
handoff are documented in [unit deactivation](../unit-deactivation.md).

Authorization uses `accommodations:read` plus `reservations:read` for preview
and `accommodations:update` plus `reservations:assign` for confirmation. No
payment permission is required to move held inventory. Payment-proof access
and payment-review actions retain their existing permissions.

Verification: lint and production build passed; 520 unit tests across 57 suites
and 179 HTTP E2E tests across 28 suites passed. The tests cover deactivation
preview/approval, booking and hold moves, conflicting plans, stale inventory,
checked-in/overdue occupancy, direct PATCH protection, permission checks and
transaction/audit failures. Authorization regressions also confirm inventory-only
Admin access with/without valid holds, required reservation-assignment authority,
and continued denial of payment-proof access and payment approval/rejection.
HTTP E2E services are mocked. Live PostgreSQL
concurrency/rollback checks have not been run for this feature. Frontend work
and deployment remain separate.

## Testing database reset

The user-authorized configured testing database reset completed on 2026-10-02.
All 58 application tables contain fixtures, enum/HRIS status checks passed, and
16 existing gallery rows were preserved without calling Cloudinary. The
housekeeping login was verified with active staff profile `TEST-2` and four
assigned tasks. See the [implementation record](./archives/testing-database-reset.md)
and [repeatable run instructions](../testing-database-reset.md).

## Current state

Milestone 22 completed the staff-profile housekeeping assignment contract and
its rollout handoff. The implementation record is
[Milestone 22](./archives/22-housekeeping-staff-assignments.md). Previous
completed milestones remain in the [archive index](./archives/README.md).

## Rollout steps

- Coordinate the breaking request, response, filter, and unit-summary change
  with the staff frontend before deployment.
- Deploy migration `20261001010000_housekeeping_staff_assignments` with the
  backend release. No configured resort database was migrated during
  implementation.
- Enable housekeeping on the active departments that can receive tasks and
  confirm managers are assigned to the correct departments. The capability
  defaults to disabled.
- Confirm task users have live housekeeping permissions and sessions. HR
  personnel authority and staff profiles do not grant housekeeping access.
- Use `GET /api/v1/housekeeping/assignees` to select eligible staff; schedule,
  leave, and attendance information is warning-only.
- Frontend implementation and deployment remain separate work.

## Verification

- Lint and build passed.
- 491 unit tests passed across 56 suites; 161 HTTP E2E tests passed across 27
  suites.
- All 37 migrations applied to the explicitly approved disposable PostgreSQL
  17 container. Prisma reported no schema drift.
- Fifteen isolated database checks passed, including the new historical
  assignment backfill, unresolved assignment clearing, task-history
  preservation, concurrent claims, and assignment-versus-employment lock
  ordering.
- No production or configured resort database was changed. Database checks
  used the labelled disposable container and did not exercise the complete
  application service over Prisma.

## Deferred work

Housekeeping frontend implementation, deployment, automatic assignment,
workload balancing, future task scheduling, notifications, payroll, and
attendance automation remain outside the completed backend milestone.


## Reference-only lookup (2026-10-03)

Public reservation, occupant, and payment-submission lookup endpoints require only `bookingReference`; booking-payment-request lookup requires only `reference`. Email is no longer required for reads. This supersedes the email requirements in older lookup examples. Reference format validation, throttling, generic not-found responses, and short-lived proof links remain enforced. Keep references private: they grant access to the existing public details and proof history. Occupant replacement and payment-proof upload retain their email fields; the SPA supplies the contact email from the reservation lookup response. Checkout still collects contact email. No migration is required. Deploy frontend and backend together; live deployment has not been verified.
