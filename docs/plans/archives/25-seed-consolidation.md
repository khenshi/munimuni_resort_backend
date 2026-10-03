# Milestone 25: Seed consolidation

Completed locally on 2026-10-03.

## Implementation

All operational demo scenarios now reside in `prisma/reset-testing.ts`.
The former demo, testing, and walk-in fixture files were consolidated and removed.
Shared foundation and account helpers remain separate. The standard Prisma seed
creates foundation data and the environment-configured bootstrap superadmin only.
Independent commands support foundation, bootstrap accounts, and development-only
demo accounts. Existing credentials, accounts, custom grants, and settings are
preserved by repeatable non-reset seeds.

The full reset retains exact target acknowledgement, environment guards, preview,
application-table locking, gallery restoration without Cloudinary operations,
all-table/status coverage checks, and one transaction. Schema and migration
history remain intact. No API or database schema changes were needed.

## Verification

Lint, build, source/seed type checks, 529 unit tests across 59 suites, and
168 HTTP E2E tests across 28 suites passed. Tests cover foundation isolation,
account preservation and modes, production rejection, exact target guards,
credential-free preview, gallery metadata preservation, transaction failure
propagation, and the retained walk-in scenarios.

No seed or reset was executed against a database. Actual PostgreSQL rollback,
full fixture coverage, and gallery restoration after a reset still need a run
against an explicitly approved disposable testing database. The configured
deployed database remains treated as production and was untouched.
