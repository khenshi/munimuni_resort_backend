# Milestone 21: Staff and HRIS — 2026-10-01

**Status:** Backend implementation and verification complete. Deployment and
staff-admin frontend implementation are separate work.

## Approved scope and implementation

- Staff profiles, departments/job titles, private contacts, employment history,
  unique optional user connections, HR and STAFF roles, explicit department
  manager assignments, and employee self-service.
- Atomic employment termination/account suspension/session revocation,
  final-superadmin protection, and rehire-before-account-reactivation rules.
- Monday–Sunday draft/publish rosters, shift templates, overnight shifts,
  published revisions, explicit day offs, and cross-week overlap checks.
- Manager-recorded attendance with actual times/breaks, pending/incomplete
  states, absence/excused outcomes, net/late/undertime minute totals, immutable
  revisions, employee correction requests, and independent approval.
- Whole-day leave requests without balances/accrual, independent approval,
  explicit duty release, withdrawal/cancellation, immutable decision history,
  and operational summaries.
- Zod/Swagger/serialized routes under `/staff`, `/hris`, and `/hris/me`;
  live HRIS account/session checks; frontend handoff in the integration guide.
- Additive migration `20261001000000_staff_hris` with overlap exclusions,
  unique links, relational constraints, append-only history triggers, and role
  grants. No configured database was migrated during implementation.

## Verification and rollout

- Lint and build passed; 481 unit tests across 56 suites and 157 HTTP E2E tests
  across 27 suites passed. HRIS contributes 54 unit tests and 12 HTTP tests,
  plus two user-account reactivation regression tests.
- All 36 migrations applied to the explicitly approved disposable PostgreSQL 17
  container; Prisma reported no schema drift. Eleven database checks passed:
  unique user links, employment and shift bounds, concurrent cross-week duties,
  concurrent approved leave, absent/time consistency, transaction rollback,
  immutable attendance/request/personnel/roster histories, and seeded legacy
  role upgrades with preserved existing grants.
- Unit/HTTP tests use mocked persistence. Database checks exercise the actual
  migration, constraints, transaction rollback and application lock order via
  PostgreSQL; they are not full browser or Prisma-service integration tests.
- The repeatable verifier is `scripts/verify-hris-database.mjs`; it requires
  `--isolated --container munimuni-hris-test-...` and a container labelled
  `codex.hris-test=true` with migrated database `hris_test`. It never reads `.env`
  or connects to the configured resort database.
- The disposable container is stopped after verification; production databases
  were not changed.
- Deploy separately after release checks; frontend implementation is outside this
  backend-and-handoff milestone.

Payroll, salary/deductions, leave balances/accrual, clocks/kiosks/biometrics,
notifications, documents, onboarding checklists, and shift swaps remain excluded.
