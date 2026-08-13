# MuniMuni Resort Management API

NestJS backend for the MuniMuni Resort Management System. The current milestone
provides the application foundation and health checks; no business modules or
database entities have been added yet.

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
npm test
npm run test:e2e
npm run prisma:generate
npm run prisma:migrate:dev -- --name <migration-name>
npm run prisma:migrate:deploy
npm run prisma:studio
```

Prisma migrations are intentionally absent until the first approved data model
is introduced.

## Foundation behavior

- Strict Zod validation for environment configuration and future request DTOs
- Structured request-aware JSON logging with sensitive headers redacted
- Helmet security headers, explicit CORS origins, and global rate limiting
- Zod-backed OpenAPI generation
- Prisma 7 with the Neon serverless adapter
- Graceful application and database-client shutdown
