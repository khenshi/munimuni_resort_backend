# Current Plan: MuniMuni Resort Management API

**Status:** Guest booking requests, staff amendments and linked manual refund settlements are implemented locally; rollout verification is pending. Guest/staff notifications and email OTP password recovery are implemented locally; booking-safe unit deactivation and walk-in/shared-evidence backends are implemented. Notification/recovery rollout and the remaining frontend work are pending.

**Last updated:** 2026-10-04

## Guest booking requests and authorized staff amendments

Implemented: booking-scoped Resend OTP and memory-token access; frozen change
previews; pending guest requests/history/withdrawal; permission-protected staff
review, direct amendment/cancellation and awaiting-contact holds; immutable
revisions and stale-version checks. Pending cases block check-in while preserving
original inventory. Approved amendments atomically transfer assignments, preserve
saved rates where applicable and expose additional balances. Staff reasons are
required and separated from guest-safe messages.

Cancellation/change settlements record agreed refunds and retained fees through
append-only adjustments. Linked manual refunds support partial payouts across
payments, mandatory online references and optional private image evidence.
Voids restore refund obligations. Payment summaries reserve outstanding refund
promises. Outbox fan-out sends guest outcome notices and reviewer submission
emails; queued reviewer eligibility is rechecked before sending.

Migration `20261004000000_booking_changes` is prepared, **unapplied**. It includes
workflow/history, settlement/evidence, outbox fan-out, initial revision backfill,
constraints and Admin/Superadmin permission grants. Apply before deployment even
while disabled. `BOOKING_CHANGES_ENABLED` defaults to false; activation requires
a distinct booking-management secret, Resend configuration, notification capture,
email capture and a running worker. No new dependency, configured database write,
push or live provider call was made. Implementation is recorded in separate
local commits for database/configuration, notifications, payments, booking
workflows and documentation.

Frontend implementation, real PostgreSQL migration/concurrency checks and live
email/media verification remain pending. Concurrency checks require an explicitly
approved disposable database and must cover competing approvals, amendments,
check-in and refunds. See the [frontend workflow](../frontend-integration-guide.md#guest-booking-management-and-staff-amendments).

Local verification passed: lint, production build, Prisma schema validation,
standalone seed type checks, 695 unit tests across 67 suites and 227 HTTP E2E
tests across 32 suites. Generated OpenAPI routes, guest/staff privacy boundaries,
examples and optional multipart refund evidence were inspected. Providers and
persistence are mocked; these checks do not establish real PostgreSQL
lock/constraint behavior.

## Guest and staff notifications

Implemented locally: guests receive booking/payment/stay emails through Resend;
staff receive an in-app inbox; guest booking-management submissions additionally email authorized reviewers. Inbox coverage includes housekeeping assignments,
published HRIS duties/day-off schedules and duties released for approved leave.
Guests keep the existing account-free booking workflow. Profiles without an
active linked login account have no staff inbox delivery. Walk-ins without
contact email remain valid.

The backend exposes personal notification list, unread count, mark-read and
mark-all routes. Inbox ownership, current permission grants and linked active
staff scope are checked from the database. Operational events notify the relevant
active permission holders; schedule and housekeeping events notify affected
employees. Draft roster edits, unchanged assignments and repeated publications
stay silent. Private proofs, internal notes and HRIS approval reasons are excluded.

Business services explicitly publish events inside their existing transactions.
Event/inbox/outbox persistence failure rolls back the business change. Guest email
runs after commit with immutable envelopes, stable provider idempotency keys,
row-lock/lease claims, bounded retries, and a 23-hour delivery deadline. Provider
failure does not undo bookings, payments or assignments. Notifications also
cover rental financial events while preserving their separate ledger rules.

Migration `20261003040000_notifications` is prepared but unapplied. All feature
flags default to false: `NOTIFICATIONS_ENABLED`, `NOTIFICATION_EMAIL_ENABLED`,
and `NOTIFICATION_WORKER_ENABLED`. Email/worker activation requires valid
Resend credentials and a verified sender; staff email is limited to the approved booking-management review workflow. No
new dependency was added. Operational reset fixtures cover the new tables and
safe expired/terminal outbox samples; inactive recovery state also preserves the
reset's existing all-table coverage check without issuing recovery credentials.

Frontend inbox integration, application rollout, live email delivery, and real
PostgreSQL migration/concurrency verification remain pending. No configured
database, reset, live mailbox or remote was changed for this feature. Implementation
changes are recorded in separate local commits for infrastructure, workflow
integration, reset fixtures and documentation.
See the [notification frontend handoff](../frontend-integration-guide.md#guest-and-staff-notifications)
for event coverage, routes, polling, navigation and rollout requirements.

Local verification passed: lint, production build, Prisma schema validation,
standalone seed type checks, 645 unit tests across 66 suites, and 208 HTTP E2E
tests across 31 suites. Generated OpenAPI notification routes, schemas, event
enums, examples and error responses were inspected. Automated tests cover recipient/permission scope,
private-field exclusion, replay prevention, transaction error propagation,
published schedules/removals, safe reset fixtures, retries, payload snapshots,
lease recovery, delivery expiry and the HTTP/OpenAPI contract. Resend calls and
persistence are mocked; real database checks require an explicitly approved
disposable target.

## Email OTP password recovery

Implementation is complete locally; rollout verification is pending.
Three separate recovery routes request a Resend OTP, exchange the OTP for a
single-use reset token, and set the new password. Active accounts of all roles
are eligible; suspended accounts remain blocked. Codes expire in 10 minutes,
reset tokens in five minutes; account send/failure limits persist across
resends. Successful resets clear forced password change and revoke sessions.

Protected routes now check live account/session status, so revoked sessions
cannot use previously issued access JWTs. Login and refresh use account locks;
password/email changes and suspension/offboarding invalidate recovery state.
The frontend workflow and environment configuration are in the
[frontend integration guide](../frontend-integration-guide.md).

Recovery defaults to disabled. Migration
`20261003030000_password_recovery` is prepared but has not been applied. Apply
it before deploying this backend version, including deployments with recovery
disabled, because existing credential/status changes invalidate recovery rows.
Resend configuration, verified sender setup, staff frontend integration,
application deployment, live email delivery, and real PostgreSQL concurrency
checks remain pending. No configured database was migrated and no live email
was sent during local implementation.

Local verification: lint, Prisma schema validation, production build, 603 unit
tests across 63 suites, and 196 HTTP E2E tests across 30 suites passed. Recovery
and session-validation behavior are covered with mocked persistence/provider
responses; HTTP contract suites mock live-session validation except the new
recovery/session rejection tests. Generated OpenAPI request/response schemas,
success codes, examples, and error contracts were inspected. PostgreSQL
lock/concurrency and migration execution remain
unverified because no disposable database target was approved for this work.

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
[seed/reset instructions](../guides/testing-database-reset.md).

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
and [repeatable run instructions](../guides/testing-database-reset.md).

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
pending. Retire compatibility proof columns only after backend rollout.

Housekeeping frontend implementation, deployment, automatic assignment,
workload balancing, future task scheduling, payroll and
attendance automation remain outside the completed backend milestone.
