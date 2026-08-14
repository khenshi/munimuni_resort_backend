# MuniMuni Resort Management API

NestJS backend for the MuniMuni Resort Management System. The current milestones
provide the application foundation, health checks, and staff identity persistence.
Authentication endpoints are not implemented yet.

## Requirements

- Node.js 22 or newer
- npm 10 or newer
- A Neon PostgreSQL database

## Local setup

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

## Foundation routes

All routes use the configurable `API_PREFIX` (`api/v1` by default).

| Method | Route                  | Purpose                                      |
| ------ | ---------------------- | -------------------------------------------- |
| GET    | `/api/v1/health/live`  | Confirms that the API process is running     |
| GET    | `/api/v1/health/ready` | Confirms that the API can query the database |
| GET    | `/api/v1/docs`         | Swagger UI (when enabled)                    |

The readiness route returns HTTP 503 when PostgreSQL cannot be reached.

## Commands

```bash
npm run build
npm run lint
npm run lint:fix
npm run format:check
npm test
npm run test:e2e
npm run prisma:generate
npm run prisma:migrate:dev -- --name <migration-name>
npm run prisma:migrate:deploy
npm run prisma:seed
npm run prisma:studio
```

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

The current Prisma schema contains only the models approved for staff identity:

- `User` for staff login identity
- `Role` and `Permission` for database-backed authorization
- `RolePermission` for explicit role assignments
- `AuthSession` for revocable, per-device refresh sessions

Customers, staff HR records, bookings, and other resort data are intentionally
not part of this milestone.

## Foundation behavior

- Strict Zod validation for environment configuration and future request DTOs
- Structured request-aware JSON logging with sensitive headers redacted
- Helmet security headers, explicit CORS origins, and global rate limiting
- Zod-backed OpenAPI generation
- Prisma 7 with the Neon serverless adapter
- Graceful application and database-client shutdown
