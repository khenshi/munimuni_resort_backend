# MuniMuni Resort Management API

Current state, architecture, decisions, completed milestones, and integration
guides are indexed in the [project documentation](./docs/README.md).

NestJS backend for the MuniMuni Resort Management System. The current milestones
provide the application foundation, health checks, staff identity persistence,
secure staff authentication, administrative staff-account management,
accommodation inventory, and customer-facing package configuration.
Security-sensitive and administrative changes are recorded in an append-only
audit history.

## Requirements

- Node.js 22–24
- npm 10 or newer
- A Neon or standard PostgreSQL database

## Development setup

The complete clone-to-run guide covers both direct Node development against an
online database and the one-device offline Docker profile:

[Development setup guide](./docs/guides/development-setup.md)

For the short Docker command list, see the [Docker development quick guide](./docs/guides/docker-development.md).

### Backend-only online setup

```bash
npm install
cp .env.example .env
npm run prisma:generate
npm run start:dev
```

Set `DATABASE_URL` to Neon's pooled connection string. Set `DIRECT_URL` to the
direct connection string used by Prisma CLI operations. Environment values are
validated at startup; the application will fail fast with a readable error when
a required value is missing or invalid.

`DIRECT_URL` is required by Prisma CLI commands, but it is not required by the
running API. Production application environments only need the pooled
`DATABASE_URL` unless they also execute migrations.

`DATABASE_PROVIDER` defaults to `neon` when absent, preserving the online
deployment. Set `DATABASE_PROVIDER=postgres` to use standard PostgreSQL over TCP
in the API and foundation/bootstrap seeds. Set `DATABASE_URL` and `DIRECT_URL`
to the local database; the same direct URL can be used for both. PostgreSQL
connection acquisition times out after five seconds and never falls back to Neon.
Existing migrations require the `btree_gist` extension and a migration role
authorized to install it. No new schema migration is needed for adapter selection.

For an explicitly selected local database, initialize with
`npm run prisma:migrate:deploy` followed by `npm run prisma:seed`. The latter
creates foundation data and the first administrator using the configured
`BOOTSTRAP_ADMIN_*` values; it does not create demo accounts. Repeat bootstrap
seeding skips an existing superadmin and does not reset credentials. Foundation
seeding preserves settings and existing grants while adding required reference
definitions. It does not reset operational records. Keep bootstrap credentials
outside images and source control. These initialization commands are explicit
operations and are not run automatically by API startup.

Local media is available through `MEDIA_PROVIDER=local`; see the
[local media guide](./docs/guides/local-media.md) for required storage, origin,
and signing-key settings. A complete offline installation still requires
disabled email behavior, documented in the [local email guide](./docs/guides/local-email.md), and persistent Docker deployment from the
[current plan](./docs/plans/current.md). Test-reset and synthetic concurrency
verification scripts still use their existing Neon adapter paths and are not
local installation/startup commands. Do not use demo seeds or database reset
scripts to initialize or update a retained local installation.

The one-device Docker stack is documented in the [local Docker deployment
guide](./docs/guides/local-deployment.md). It builds the API and both frontend
repositories, keeps PostgreSQL and local media in named volumes, and binds
browser-facing services to loopback ports.

## Foundation routes

All routes use the configurable `API_PREFIX` (`api/v1` by default).

| Method | Route                  | Purpose                                      |
| ------ | ---------------------- | -------------------------------------------- |
| GET    | `/api/v1/health/live`  | Confirms that the API process is running     |
| GET    | `/api/v1/health/ready` | Confirms that the API can query the database |
| GET    | `/api/v1/docs`         | Swagger UI (when enabled)                    |

The readiness route returns HTTP 503 when PostgreSQL cannot be reached.

Swagger documents successful responses and the applicable `400`, `401`, `403`,
`404`, `409`, `429`, and `503` errors for each route. Error operations share a
consistent documented schema containing `statusCode`, `message`, and optional
validation `errors`. Successful JSON responses include realistic named examples;
`204 No Content` operations intentionally have no response body.

## Staff authentication routes

| Method | Route                          | Purpose                              |
| ------ | ------------------------------ | ------------------------------------ |
| POST   | `/api/v1/auth/login`           | Authenticate and create a session    |
| POST   | `/api/v1/auth/refresh`         | Rotate the refresh token             |
| POST   | `/api/v1/auth/logout`          | Revoke the current session           |
| POST   | `/api/v1/auth/logout-all`      | Revoke every session for the user    |
| POST   | `/api/v1/auth/change-password` | Change password and revoke sessions  |
| GET    | `/api/v1/auth/me`              | Return the authenticated staff user  |
| PATCH  | `/api/v1/auth/me`              | Update the current staff name        |

Login and refresh return a 15-minute access JWT in the response body. The refresh
token is stored only in a rotating, seven-day `HttpOnly` cookie. Browser clients
must send requests with credentials enabled and keep the access token in memory.
Cookie-authenticated routes reject requests whose `Origin` is not listed in
`CORS_ORIGINS`.

After changing a password, all refresh sessions are revoked. The frontend should
discard its access token and return the user to login. Accounts with
`mustChangePassword` can access only the identity, password-change, and logout
operations until the password is changed.

## Staff administration routes

| Method | Route                              | Purpose                          |
| ------ | ---------------------------------- | -------------------------------- |
| POST   | `/api/v1/users`                    | Create a staff account           |
| GET    | `/api/v1/users`                    | List visible staff accounts      |
| GET    | `/api/v1/users/:id`                | Get a visible staff account      |
| PATCH  | `/api/v1/users/:id`                | Update identity or role          |
| PATCH  | `/api/v1/users/:id/status`         | Suspend or reactivate an account |
| POST   | `/api/v1/users/:id/reset-password` | Assign a temporary password      |
| GET    | `/api/v1/roles`                    | List assignable roles            |
| GET    | `/api/v1/permissions`              | List the permission catalog      |
| PUT    | `/api/v1/roles/:key/permissions`   | Replace role permissions         |

Superadmins can manage all initial roles. Admins can manage only manager and
front-desk accounts. Role changes, suspension, and password resets revoke the
target account's active refresh sessions; the final active superadmin cannot be
demoted or suspended. See the
[Milestone 4 documentation](./docs/plans/archives/04-staff-account-administration.md) for the
permission and lifecycle rules.

## Audit-log route

| Method | Route                | Purpose                             |
| ------ | -------------------- | ----------------------------------- |
| GET    | `/api/v1/audit-logs` | List security and administrative events |

Audit-log access requires both the `audit:read` permission and the
`SUPERADMIN` role. Results support actor, action, target, and date filtering.
Passwords, password hashes, tokens, cookies, and authorization headers are
never stored. See the
[Milestone 5 documentation](./docs/plans/archives/05-audit-logging.md) for the event contract.

## Accommodation inventory routes

Staff inventory routes are available under `/api/v1/amenities`,
`/api/v1/accommodation-types`, and `/api/v1/accommodation-units`. They support
creation, paginated listing, detail lookup where applicable, and updates through
the `accommodations:read`, `accommodations:create`, and
`accommodations:update` permissions.

`GET /api/v1/public/accommodation-types` is public and returns only active types
that have an active physical unit. See the
[Milestone 7 documentation](./docs/plans/archives/07-accommodation-inventory.md) for routes and
activation rules.

## Package routes

Staff can create, list, view, and update packages through `/api/v1/packages`
using the `packages:read`, `packages:create`, and `packages:update` permissions.

| Method | Public route                    | Purpose                 |
| ------ | ------------------------------- | ----------------------- |
| GET    | `/api/v1/public/packages`       | List active packages    |
| GET    | `/api/v1/public/packages/:slug` | View an active package  |

See the [Milestone 8 documentation](./docs/plans/archives/08-packages.md) for pricing and
composition rules.

## Commands

```bash
npm run build
npm run lint
npm run lint:fix
npm run format:check
npm test
npm run test:e2e
npm run verify:test-db
npm run prisma:generate
npm run prisma:migrate:dev -- --name <migration-name>
npm run prisma:migrate:deploy
npm run prisma:seed
npm run prisma:studio
```

### Local test database

Database verification uses an isolated Docker PostgreSQL instance on
`127.0.0.1:55439`. Its credentials are test-only and its data directory is a
container tmpfs, so stopping the Compose project discards all data.

```bash
npm run db:test:up
npm run prisma:migrate:test
npm run test:e2e
npm run db:test:down
```

`npm run verify:test-db` performs startup, ordered migration deployment, and
the route E2E suite. Use `npm run db:test:reset` for a completely fresh test
database. Never replace these test URLs with a production database.

For a new environment, apply the committed migrations and then run the seed:

```bash
npm run prisma:migrate:deploy
npm run prisma:seed
```

The seed creates the initial permissions, the `SUPERADMIN`, `ADMIN`, `MANAGER`,
and `FRONT_DESK` roles, and the first superadmin account. It is idempotent and
does not replace the password of an existing superadmin. Set the four
`BOOTSTRAP_ADMIN_*` variables before running it. The first superadmin is required
to change the temporary password when authentication endpoints become available.

## Identity persistence

The current Prisma schema contains the approved identity, audit, and
accommodation inventory and package models:

- `User` for staff login identity
- `Role` and `Permission` for database-backed authorization
- `RolePermission` for explicit role assignments
- `AuthSession` for revocable, per-device refresh sessions
- `AuditLog` for append-only security and administrative history
- `AccommodationType`, `AccommodationUnit`, `Amenity`, and
  `AccommodationTypeAmenity` for physical accommodation inventory
- `Package`, `PackageAccommodationRequirement`, and `PackageInclusion` for
  customer-facing package configuration
- Reservation, guest/occupant, accommodation-requirement, and unit-assignment
  records for booking operations
- `Payment`, `PaymentRefund`, and `PaymentSubmission` for verified ledger
  entries and private customer payment claims

Staff HR records, check-in/check-out, maintenance, notifications, and online
payment-gateway processing remain future modules.

## Authentication configuration

Use separate random values of at least 32 characters for `JWT_ACCESS_SECRET` and
`JWT_REFRESH_SECRET`; startup validation rejects identical secrets. In production,
serve the API over HTTPS and set `AUTH_COOKIE_SECURE=true`. `SameSite=None` is
accepted only with secure cookies enabled.

## Foundation behavior

- Strict Zod validation for environment configuration and future request DTOs
- Structured request-aware JSON logging with sensitive headers redacted
- Helmet security headers, explicit CORS origins, and global rate limiting
- Zod-backed OpenAPI generation
- Prisma 7 with the Neon serverless adapter
- Graceful application and database-client shutdown
