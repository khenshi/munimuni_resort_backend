# Milestone 1: Application Foundation

## Goal

Prepare a secure, validated, and maintainable NestJS application shell before
introducing resort business modules.

## Implemented scope

- Strict TypeScript configuration
- Strict Zod environment validation
- Type-safe NestJS `ConfigService` access
- Structured request-aware logging with `nestjs-pino`
- Authorization and cookie header redaction
- Helmet security headers
- Explicit credentialed CORS configuration
- Global request throttling
- Swagger and `nestjs-zod` integration
- Configurable `/api/v1` API prefix
- Prisma 7 configured with the Neon serverless adapter
- Separate pooled runtime and direct migration connection strings
- Graceful application and Prisma shutdown
- Liveness and database-readiness routes
- ESLint and Prettier exclusions for generated Prisma files
- Non-mutating lint and formatting-check commands

## Routes

| Method | Route                  | Purpose                                      |
| ------ | ---------------------- | -------------------------------------------- |
| GET    | `/api/v1/health/live`  | Confirms that the API process is running     |
| GET    | `/api/v1/health/ready` | Confirms that PostgreSQL can be queried       |
| GET    | `/api/v1/docs`         | Swagger UI when explicitly enabled           |

Health routes are public and excluded from rate limiting so infrastructure probes
cannot receive false `429 Too Many Requests` responses.

## Important decisions

- Use the simple NestJS controller → service → Prisma request flow.
- Organize source code by feature.
- Use Zod and `nestjs-zod`; do not use `class-validator`.
- Keep Swagger disabled by default.
- Require only the pooled `DATABASE_URL` at API runtime.
- Require `DIRECT_URL` only for Prisma CLI operations.
- Do not introduce generic repositories, CQRS, queues, caching, or shared utility
  layers without a demonstrated requirement.

## Verification

- Prisma Client generation
- Strict TypeScript compilation
- Production build
- ESLint
- Prettier
- Unit tests
- Health-route end-to-end tests
- Production dependency audit

## Deferred work

All business modules, authentication, users, bookings, payments, and operational
workflows were outside this milestone.
