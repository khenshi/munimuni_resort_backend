# Testing database reset implementation

Completed on 2026-10-02 after the user explicitly requested the configured
database reset. No commits or pushes were requested or performed.

## Implementation

- Added `npm run db:reset:testing` with a read-only preview, development/test
  mode guard, explicit target acknowledgement, and a single reset transaction.
- Captures and restores existing catalog gallery URLs and metadata without
  calling Cloudinary. Synthetic provider identifiers protect original assets
  from fixture deletion through the API.
- Reuses booking/rental fixtures and adds HRIS, housekeeping, material ledger,
  additional payment, reconciliation, and equipment occupancy scenarios.
- Validates nonempty data across every application table, all Prisma enum
  values, and HRIS employment/attendance/leave/correction statuses before commit.
- Adds a dedicated housekeeping account and links it to active staff profile
  `TEST-2` with four assigned housekeeping tasks in the testing reset.
- Updates payment fields in the demo seed and adds migration
  `20261002000000_superseded_payment_submission_constraint` for the existing
  `SUPERSEDED` API/schema status.

Live execution exposed two fixture assumptions: early-check-in/corkage records
were expected to survive truncation, and quantity equipment omitted its required
unavailable quantity. Those attempts rolled back. Booking extras now use upserts
and quantity equipment explicitly supplies unavailable stock. Safe error codes,
constraint names, and stage output help diagnose failures without exposing
database URLs or private records. The transaction timeout allows for remote
database round trips.

## Verification

- Preparation: lint, application build, seed TypeScript check, 491 unit tests,
  162 HTTP E2E tests, formatting, and target preview passed.
- After fixture fixes: lint, seed TypeScript check, and diff checks passed.
- Prisma reported all 38 migrations already applied; no migration was pending.
- The reset committed with nonempty fixtures across all 58 application tables
  and successful enum/HRIS status coverage checks.
- All 16 pre-reset gallery rows were restored: seven package, seven
  accommodation-type, and two equipment-type images.
- A separate read-only query verified the housekeeping account is active,
  has the HOUSEKEEPING role and task-update permission, accepts the shared
  development password hash, requires no initial password change, and links to
  active `TEST-2` in a housekeeping-enabled department with four assigned tasks.
- The separate query confirmed the committed gallery count is 16.

A second successful reset and full browser workflows remain unverified.
Scenario coverage does not imply exhaustive validation of every edge case.
Use the [run guide](../../guides/testing-database-reset.md) for future resets.
