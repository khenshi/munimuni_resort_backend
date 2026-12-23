# Muni-Muni Resort Management API

NestJS + Prisma REST API powering the **Muni-Muni Beach Resort** platform—serving both the customer-facing booking portal and the internal staff administration dashboard.

## Table of Contents

- [Key Capabilities](#key-capabilities)
- [Tech Stack](#tech-stack)
- [Architecture & Security](#architecture--security)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
  - [Requirements](#requirements)
  - [Local Setup (Node.js)](#local-setup-nodejs)
  - [Full-Stack Docker Setup](#full-stack-docker-setup)
  - [Database Migrations & Seeding](#database-migrations--seeding)
- [Core API Areas](#core-api-areas)
- [Available Scripts](#available-scripts)
- [Testing & Verification](#testing--verification)
- [Documentation](#documentation)
- [Related Repositories](#related-repositories)

## Key Capabilities

- **Authentication & RBAC** — Staff login with short-lived access JWTs, rotating `HttpOnly` refresh cookies, session revocation, password recovery, and database-backed role/permission management (`SUPERADMIN`, `ADMIN`, `MANAGER`, `FRONT_DESK`).
- **Accommodations & Packages** — Manage amenities, accommodation types, physical units, and day-tour/overnight packages with seasonal pricing, included/additional guest pricing, and public catalog endpoints.
- **Reservations & Checkout Holds** — Server-timed checkout holds, live availability and quoting, guest/occupant records, check-in/check-out lifecycle, booking extras, vouchers with transactional redemption limits, and global booking date blocks.
- **Guest Booking Management** — Email OTP verification for guest-initiated booking amendments, cancellations, refund tracking, and request history.
- **Payments & Revenue** — Manual payment-proof submission and staff review queue, payment accounts, verified payment ledger, refunds, and financial/revenue reporting.
- **Housekeeping & Inventory** — Housekeeping tasks, room-type linen standards, multi-location material balances, and versioned stock movement history.
- **Equipment & Rentals** — Rental equipment catalog, rates, and concurrency-safe rental tracking.
- **HRIS** — Staff directory profiles, shift scheduling/rosters, attendance tracking, leave requests, and personnel history.
- **Notifications, Media & Audit Logs** — Transactional guest emails (Resend or disabled offline mode), Cloudinary or signed local media storage, optional Redis public catalog caching, and append-only security/administrative audit logging.

## Tech Stack

- **Framework**: [NestJS 11](https://nestjs.com/) & [TypeScript 5](https://www.typescriptlang.org/)
- **Database & ORM**: [PostgreSQL](https://www.postgresql.org/) (Neon Serverless or standard TCP PostgreSQL) with [Prisma 7](https://www.prisma.io/)
- **Validation & API Docs**: [Zod 4](https://zod.dev/) (`nestjs-zod`) & Swagger / OpenAPI (`@nestjs/swagger`)
- **Security**: Argon2 password hashing, JWT + rotating `HttpOnly` cookies, Helmet, CORS origin checks, and global rate limiting (`@nestjs/throttler`)
- **Observability**: Structured JSON logging via [Pino](https://getpino.io/) (`nestjs-pino`) with automatic redaction of credentials, tokens, and private media URLs
- **Integrations**: [Cloudinary](https://cloudinary.com/) (or local signed media), [Resend](https://resend.com/) (transactional email), and optional [Redis](https://redis.io/) (public catalog cache)

## Architecture & Security

- **Environment validation**: All environment variables are strictly validated with Zod at startup; the process fails fast on missing or invalid values.
- **Session model**: Access tokens expire in 15 minutes (in-memory on the client); refresh tokens live in 7-day rotating `HttpOnly` cookies protected by explicit `CORS_ORIGINS` checks.
- **Database adapters**: Supports both Neon (`DATABASE_PROVIDER=neon`, default) and standard PostgreSQL (`DATABASE_PROVIDER=postgres`). Existing migrations require the `btree_gist` PostgreSQL extension.
- **Redacted logging**: Authorization headers, cookies, passwords, OTPs, reset/management tokens, and signed URL parameters are redacted automatically in request logs.

## Project Structure

```text
munimuni_resort_backend/
├── docker/                     # Local Docker environment templates and helper configs
├── docs/                       # Setup guides, integration contracts, and plans
├── prisma/                     # Prisma schema, migrations, and seed scripts
├── scripts/                    # Swagger generation, email previews, and verification scripts
├── src/
│   ├── accommodations/         # Accommodation types, physical units, and amenities
│   ├── audit/                  # Append-only security and administrative audit logs
│   ├── auth/                   # JWT auth, rotating refresh sessions, and password recovery
│   ├── booking-date-blocks/    # Global booking blackout dates
│   ├── booking-extras/         # Optional add-ons and extra charges
│   ├── booking-management/     # Guest OTP verification, amendments, and cancellations
│   ├── config/                 # Zod environment schema and configuration
│   ├── equipment/              # Rental equipment catalog
│   ├── equipment-rentals/      # Guest equipment rental operations
│   ├── guests/                 # Guest and occupant management
│   ├── health/                 # Liveness and database readiness probes
│   ├── housekeeping/           # Room housekeeping tasks and workflows
│   ├── housekeeping-inventory/ # Material stock locations, balances, and movements
│   ├── hris/                   # Staff profiles, rosters, attendance, and leave management
│   ├── media/                  # Cloudinary and signed local media providers
│   ├── notifications/          # Staff notifications and guest transactional emails
│   ├── packages/               # Day-tour and overnight packages and seasonal pricing
│   ├── payments/               # Payment ledger, proof submissions, accounts, and refunds
│   ├── permissions/            # Permission catalog
│   ├── prisma/                 # Database client and adapter configuration
│   ├── reservations/           # Quotes, checkout holds, reservations, check-in/out
│   ├── revenue/                # Revenue and financial reporting
│   ├── roles/                  # Role definitions and permission grants
│   ├── settings/               # Resort operational settings
│   ├── users/                  # Staff account administration
│   └── vouchers/               # Voucher management and discount validation
├── test/                       # Jest end-to-end test suites
├── compose.test.yaml           # Isolated Docker PostgreSQL for E2E testing
├── docker-compose.local.yaml   # Full-stack local Docker deployment
├── docker-compose.dev.yaml     # Hot-reload Docker development override
├── Dockerfile                  # Production container build
└── package.json
```

## Getting Started

### Requirements

- **Node.js** 22–24
- **npm** 10 or newer
- **PostgreSQL** (Neon or local PostgreSQL with the `btree_gist` extension)
- **Docker** (optional, for the isolated test database or full-stack local deployment)

### Local Setup (Node.js)

```bash
git clone https://github.com/khenshi/munimuni_resort_backend.git
cd munimuni_resort_backend
npm ci
cp .env.example .env
npm run prisma:generate
npm run start:dev
```

Configure `.env` before starting:

- Set `DATABASE_URL` and `DIRECT_URL` (for Neon, use pooled and direct URLs respectively; for local PostgreSQL, set `DATABASE_PROVIDER=postgres` and point both to your local database).
- Set distinct 32+ character secrets for `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (startup rejects identical secrets).
- Configure media (`MEDIA_PROVIDER=cloudinary` or `local`) and email (`EMAIL_PROVIDER=disabled` or `resend`).

By default, the API runs at `http://localhost:3100/api/v1` and serves Swagger UI at `http://localhost:3100/api/v1/docs` when `SWAGGER_ENABLED=true`.

### Full-Stack Docker Setup

The repository includes Compose configurations to run PostgreSQL, the API, the admin dashboard, and the customer booking frontend together:

- See the [Development Setup Guide](./docs/guides/development-setup.md) for the complete online and offline walkthrough.
- See the [Docker Development Quick Guide](./docs/guides/docker-development.md) and [Local Docker Deployment Guide](./docs/guides/local-deployment.md) for Docker commands.

### Database Migrations & Seeding

Apply committed migrations and seed foundation data plus the initial superadmin account:

```bash
npm run prisma:migrate:deploy
npm run prisma:seed
```

Set `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_ADMIN_FIRST_NAME`, and `BOOTSTRAP_ADMIN_LAST_NAME` in `.env` before running the seed for the first time. Seeding is idempotent and will not overwrite an existing superadmin's credentials.

## Core API Areas

All routes are served under `API_PREFIX` (`api/v1` by default). Interactive schemas and response examples are available at `/api/v1/docs` when Swagger is enabled.

| Area | Base Routes | Notes |
| --- | --- | --- |
| Health & Docs | `/health/live`, `/health/ready`, `/docs` | Liveness, DB readiness (`503` on failure), Swagger UI |
| Staff Auth | `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/me`, `/auth/change-password` | JWT + rotating `HttpOnly` refresh cookie |
| Staff & RBAC | `/users`, `/roles`, `/permissions`, `/audit-logs` | Role-scoped account administration and audit trail |
| Catalog | `/amenities`, `/accommodation-types`, `/accommodation-units`, `/packages`, `/booking-extras`, `/vouchers` | Staff management + `/public/*` customer endpoints |
| Bookings | `/reservations`, `/booking-date-blocks`, `/public/checkout-holds`, `/public/reservations/*` | Availability, quotes, holds, and guest booking management |
| Finance | `/payments`, `/revenue`, `/public/booking-payment-requests` | Proof review, ledger, refunds, and financial reports |
| Operations | `/housekeeping`, `/housekeeping-inventory`, `/equipment`, `/equipment-rentals`, `/guests`, `/hris`, `/notifications`, `/settings` | Day-to-day resort operations |

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run start:dev` | Start the NestJS server in watch mode |
| `npm run build` | Generate Prisma client and compile TypeScript |
| `npm run start:prod` | Run the compiled production build (`dist/main`) |
| `npm run lint` / `npm run lint:fix` | Run or auto-fix ESLint checks |
| `npm run format` / `npm run format:check` | Format or check formatting with Prettier |
| `npm test` | Run Jest unit tests |
| `npm run test:e2e` | Run Jest end-to-end tests |
| `npm run verify:test-db` | Start isolated test DB, apply migrations, and run E2E suite |
| `npm run prisma:generate` | Regenerate Prisma client |
| `npm run prisma:migrate:dev` | Create and apply a development migration |
| `npm run prisma:migrate:deploy` | Apply committed migrations |
| `npm run prisma:seed` | Run foundation and bootstrap admin seed |
| `npm run prisma:studio` | Open Prisma Studio |
| `npm run swagger:generate` | Export the OpenAPI/Swagger specification |

## Testing & Verification

End-to-end database tests run against an isolated tmpfs PostgreSQL container on `127.0.0.1:55439`:

```bash
npm run db:test:up
npm run prisma:migrate:test
npm run test:e2e
npm run db:test:down
```

Or run the combined verification script:

```bash
npm run verify:test-db
```

## Documentation

Full guides, integration contracts, and architecture notes are indexed in [docs/README.md](./docs/README.md):

- [Development Setup Guide](./docs/guides/development-setup.md)
- [Docker Development Quick Guide](./docs/guides/docker-development.md)
- [Local Docker Deployment Guide](./docs/guides/local-deployment.md)
- [Local Media Guide](./docs/guides/local-media.md)
- [Local Email Guide](./docs/guides/local-email.md)
- [Public Catalog Cache Guide](./docs/guides/catalog-cache.md)

## Related Repositories

- **Admin Dashboard**: [khenshi/munimuni-resort-admin](https://github.com/khenshi/munimuni-resort-admin)
- **Guest Booking Frontend**: [khenshi/munimuni_resort_booking](https://github.com/khenshi/munimuni_resort_booking)
