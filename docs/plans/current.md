# Current Plan: MuniMuni Resort Management API

**Status:** Payment-proof normalization implemented and migrated on the deployed database; normalized backend deployment confirmation pending. Walk-in, housekeeping, and unit-deactivation frontend rollout remain pending.

**Last updated:** 2026-10-03

## Payment-proof normalization

`PaymentEvidence` is now the only proof-metadata model. Booking requests and
balance-payment submissions create evidence transactionally; approval links the
same evidence to the payment. Rejected/superseded submissions retain evidence.
Cash and reference-only walk-ins still have no evidence requirement. API proof
responses and access permissions are unchanged.

Migration `20261003020000_normalize_payment_evidence` validates existing booking
proofs, backfills balance-submission proofs, and removes duplicated columns and
the booking compatibility trigger. It must run during a coordinated write pause
with the normalized backend release. Recovery SQL restores legacy columns and
compatibility triggers for an older backend without deleting shared evidence.

The consolidated reset now creates only related evidence metadata, including
approved links and distinct cloned proofs. Foundation and account seeds remain
focused on their existing responsibilities. Current-plan conflict markers were
resolved while retaining unit-deactivation, walk-in, and seed records.

Verification: lint, build, source/seed type checks, Prisma validation, 560 unit
tests across 60 suites, and 185 HTTP E2E tests across 29 suites passed. The
explicitly approved isolated PostgreSQL container applied all 41 migrations;
the full reset populated all 59 application tables and passed status coverage.
A second reset preserved ten gallery rows without provider operations.
Ownership constraints, backfill preservation, invalid-data rejection,
transaction rollback, and legacy recovery passed on isolated database copies.
The normalization migration was applied to the user-confirmed deployed resort
database during the confirmed write pause. Private before/after snapshots verify
preserved application records and financial history, all eight existing evidence
rows unchanged, and four balance-submission proofs backfilled (12 evidence rows
in total). All fourteen legacy proof columns and the compatibility trigger were
removed. All 41 migrations are applied and Prisma reports no drift. No demo seed
or reset was run on the deployed database.

See [normalization rollout and recovery](../payment-evidence-normalization.md).
The user controls publishing and Render pause/deployment; the database migration
is complete and live application verification awaits the normalized Render
deployment and release identification. Keep writers paused until verification.

## Walk-in bookings and shared payment evidence

Walk-in creation and shared client/walk-in evidence storage are implemented.
Client proof requirements/review and separate walk-in check-in remain intact.
Existing client evidence is retained on rejection and linked to its payment on
approval without creating another screenshot record.

- Lint, build, Prisma schema validation, source/seed type checks, 518 unit tests
  across 58 suites, and 168 HTTP E2E tests across 28 suites passed.
- Both migrations `20261003000000_walk_in_bookings` and
  `20261003010000_shared_payment_evidence` were applied to the user-confirmed
  deployed development database on 2026-10-03. It was treated as resort data:
  no reset, full demo seed, financial correction, or provider upload occurred.
- A private before/after data snapshot was retained outside the repository.
  Existing records in all 58 previous application tables were preserved;
  reservations gained their advance-reservation classification. Eight client
  request evidence records were backfilled, including one approved payment
  link. The compatibility trigger is installed and Prisma reports no drift.
- Updated development seed definitions cover cash/online walk-ins, optional
  email/screenshots, extras, occupants, and overnight assignments. Fixture
  reruns skip existing walk-in records; production-mode fixtures are rejected.
- Backend application deployment, frontend integration, and complete live
  workflow/concurrency/provider verification remain pending.
- Records: [Milestone 23](./archives/23-walk-in-bookings.md) and
  [shared evidence rollout](./archives/24-shared-payment-evidence.md).

## Seed consolidation

Completed locally: one operational reset file, separate foundation/account
helpers, and independent seed commands. `npm run prisma:seed` now creates only
foundation data and the configured bootstrap account. Demo account credentials
remain unchanged and development-only. Gallery preservation and transactional
reset guards remain intact.

Lint, build, source/seed type checks, 529 unit tests across 59 suites, and
168 HTTP E2E tests across 28 suites passed. No database seed/reset was run;
complete reset validation awaits an explicitly approved disposable database.
See [Milestone 25](./archives/25-seed-consolidation.md) and the
[seed/reset instructions](../testing-database-reset.md).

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

Milestone 23 completed the walk-in backend API and frontend handoff. Its
database migration is applied; complete live workflow/concurrency verification,
staff frontend, and backend application deployment remain pending.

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

## Housekeeping verification (previous milestone)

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

Walk-in staff frontend implementation, complete live database workflow and
concurrency checks, provider verification, and application deployment remain
pending. Payment-proof normalization requires its coordinated migration/release.

Housekeeping frontend implementation, deployment, automatic assignment,
workload balancing, future task scheduling, notifications, payroll, and
attendance automation remain outside the completed backend milestone.


## Reference-only lookup (2026-10-03)

Public reservation, occupant, and payment-submission lookup endpoints require only `bookingReference`; booking-payment-request lookup requires only `reference`. Email is no longer required for reads. This supersedes the email requirements in older lookup examples. Reference format validation, throttling, generic not-found responses, and short-lived proof links remain enforced. Keep references private: they grant access to the existing public details and proof history. Occupant replacement and payment-proof upload retain their email fields; the SPA supplies the contact email from the reservation lookup response. Checkout still collects contact email. No migration is required. Deploy frontend and backend together; live deployment has not been verified.
