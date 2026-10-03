# Agent Instructions

This file is the canonical repository-wide guide for coding agents. Read it
before making changes, then read [`docs/plans/current.md`](./docs/plans/current.md)
to understand the active work. The repository is the source of truth; do not
rely on previous conversations.

## Project

MuniMuni Resort Management API: a NestJS REST backend used by a customer
booking frontend and an authenticated staff-administration frontend.

- Node.js 22–24, TypeScript, NestJS 11, REST/OpenAPI
- Zod through `nestjs-zod`; Prisma 7 with Neon PostgreSQL
- Cloudinary for media, JWT with rotating refresh sessions, `nestjs-pino`
- Jest for unit and E2E tests

The repository is organized by feature under `src/`. Current operational areas
include staff identity/authentication/RBAC, audit logs, settings,
accommodations, packages, equipment, media, reservations, guests, payments,
equipment rentals, and staff/HRIS. Notifications, payment-gateway automation,
offline synchronization, payroll, maintenance, and reporting remain future scope
unless the current plan explicitly approves them.

## Architecture

```text
Customer frontend ─┐
                   ├─ HTTPS/REST ─ NestJS controllers ─ services ─ Prisma/Neon
Staff frontend ────┘                         │
                                             └─ Media service ─ Cloudinary
```

`AppModule` composes feature modules. Controllers own HTTP concerns, services
own business rules, Prisma owns persistence, and Zod DTOs define request
validation plus OpenAPI contracts. Global authentication/permission guards,
serialization, throttling, Helmet, CORS, and structured logging form the HTTP
boundary. Keep cross-feature workflows explicit and avoid circular imports.

Important module boundaries:

- `auth`, `users`, `permissions`: staff identity, sessions, and RBAC.
- `audit`, `settings`: append-only security history and mutable resort policy.
- `accommodations`, `packages`, `equipment`, `media`: sellable profiles,
  physical inventory, and image metadata/storage integration.
- `reservations`: quotes, payment-reviewed creation, snapshots, expiration,
  status/lifecycle actions, and accommodation assignment.
- `guests`: reusable guest profiles and reservation-specific occupants.
- `payments`: append-style reservation ledger/refunds, legacy proofs, and the
  combined payment-proof request flow for new bookings.
- `equipment-rentals`: checked-in-stay rentals, separate rental money, returns,
  charges, payments, and timed extensions.
- `hris`: personnel profiles, user links, departmental rosters, manager-recorded
  attendance, leave/correction approvals, and employee self-service. No payroll.
- `common`, `config`, `prisma`, `health`: genuinely shared infrastructure.

## Business and data invariants

- Package prices, requirements, inclusion data, policies, and stay schedules
  are snapshotted onto bookings. Later catalog or settings edits do not rewrite
  historical reservations.
- Quotes and availability are non-binding. Reservation/payment-request
  submission rechecks price, capacity, and assignments transactionally.
- New customer bookings submit checkout details and full-payment proof together.
  An accepted proof can hold inventory during review; approval creates the
  fully paid confirmed reservation. Unpaid creation routes return `410`.
- Staff walk-ins start today in Manila and require full payment. Staff validates
  cash or online payment on the spot; online references are mandatory and private
  screenshots are optional. Creation confirms the booking without checking in.
- Review-held and booked units share the database exclusion protection. Holds
  transfer to the approved reservation atomically; reconciliation conflicts
  retain evidence without promising inventory.
- Customers do not need accounts. Public lookup uses only the booking or payment-request reference and
  must remain throttled and minimal. Mutation endpoints retain email checks.
- Money is stored as PostgreSQL decimal and returned as decimal strings. Do not
  use JavaScript numbers as the API contract.
- Day-tour capacity is shared; overnight accommodation overlap and current
  physical occupancy are evaluated separately. An overdue occupied unit stays
  unavailable until staff records departure.
- Check-in requires a confirmed, fully settled booking, complete occupants,
  valid assignments, a free unit, and the saved Manila arrival window.
  Check-out requires complete occupants, zero reservation balance, returned
  rentals, and zero rental debt. Actions are server-timed and idempotent.
- Current occupancy is separate from scheduled assignment ranges. Check-out
  clears current occupancy but retains scheduled booking protection and history.
- Equipment rentals are on-site and for checked-in guests only. Rental charges
  and payments are separate from the reservation ledger. Unreturned equipment
  or rental debt blocks stay check-out.
- Equipment supports both `QUANTITY` and `INDIVIDUAL` tracking. Rental types
  may use `PER_HOUR`, `PER_DAY`, `PER_USE`, or whole-minute `PER_INTERVAL`
  pricing. Issuance is fully prepaid and idempotent; physical return and
  financial clearance are separate operations, and timed extensions are
  prepaid from the existing due time.
- Financial records and audit history are append-only. Corrections use explicit
  void/refund flows with reasons; do not edit or delete ledger history.

## Durable technical decisions

- Use feature-based NestJS modules, thin controllers, and service-owned rules.
- Use Zod and `nestjs-zod` for DTO/config validation and Swagger generation;
  never add `class-validator` or `class-transformer`.
- Use `nestjs-pino` for application logs; never add ad-hoc `console` logging.
- Runtime Prisma uses pooled `DATABASE_URL`; Prisma CLI migrations use direct
  `DIRECT_URL`. Use `prisma migrate dev` only for local development and
  `prisma migrate deploy` for deployed environments.
- Access JWTs are short-lived and held in frontend memory. Refresh tokens are
  rotated, hashed in `AuthSession`, and delivered via secure `HttpOnly` cookie.
  Preserve origin checks, permission guards, throttling, audit, and response
  serialization protections.
- Cloudinary stores image bytes; PostgreSQL stores provider-safe ownership and
  metadata. Keep provider-specific behavior behind the media service.
- PostgreSQL constraints, transactions, and advisory locks are the final
  concurrency authority for capacity, assignments, occupancy, and money.
- Operating clocks use `Asia/Manila` and `HH:mm`. Settings changes affect new
  submissions; saved booking/rental snapshots remain unchanged. Approved
  defaults are overnight `14:00`/`12:00`, day-tour `08:00`/`17:00`, and rental
  opening/cutoff `06:00`/`17:00`.
- Mutable resort operating policy is stored in a singleton settings record.
  Retired deposit/window fields may remain in storage for historical
  compatibility but are not part of the current frontend contract.
- Use explicit permissions and database-backed roles. Protect the final active
  superadmin from demotion or suspension.

## Implementation workflow

1. Inspect the relevant source, tests, Prisma schema/migrations, Swagger
   examples, and the active plan. Read the frontend guide for API contract
   changes and the test-account file only when test credentials are needed.
2. Confirm business rules, API/data impact, migration needs, and the smallest
   approved milestone. Explain material trade-offs before implementation.
3. Make the smallest focused change using existing feature-module patterns.
   Do not build speculative modules or perform unrelated refactors.
4. Keep controllers thin and synchronize runtime behavior, Zod schemas,
   Swagger examples, Prisma models/migrations, tests, and docs.
5. Verify proportionately. Normally run `npm run lint`, `npm test`, and
   `npm run build`; for route or contract changes also run
   `npm run test:e2e`. Run live database/concurrency checks only against an
   explicitly approved development/test database.
6. Update [`docs/plans/current.md`](./docs/plans/current.md) when active work,
   blockers, or next steps change. When a plan is finished, move its plan and
   implementation record into `docs/plans/archives/` and update the index.

## Security and data rules

- Never commit `.env` files, credentials, tokens, database URLs, customer data,
  provider secrets, private keys, or production exports.
- Never run `prisma/reset-testing.ts` or demo account seeding against production.
  Demo accounts use a known development password.
- Do not expose password hashes, tokens, cookies, authorization headers,
  provider identifiers, idempotency fingerprints, or permanent private-media
  URLs in responses or audit records.
- Preserve origin restrictions for cookie-authenticated routes and use HTTPS
  with secure cookies in production.
- Public quotes and availability checks must not hold inventory. Reservation
  creation and payment-proof approval must recheck rules transactionally.
- Do not run destructive data commands, reset databases, rewrite Git history,
  commit, push, or change remotes unless the user explicitly requests it.

## Documentation layout

- [`docs/plans/current.md`](./docs/plans/current.md) is the only active-plan and
  current-state document.
- [`docs/plans/archives/`](./docs/plans/archives/) contains completed milestone
  records and historical/finished plans. Read it only when historical detail
  or a prior decision is relevant.
- [`docs/frontend-integration-guide.md`](./docs/frontend-integration-guide.md)
  is the canonical frontend handoff. Add contract and workflow notes there
  whenever a frontend-facing feature is completed.
- [`docs/test-accounts.md`](./docs/test-accounts.md) contains development-only
  accounts and seeded test records. Never copy its credentials into code or
  production documentation.
- [`docs/README.md`](./docs/README.md) is a lightweight documentation index.

## Definition of done

Behavior is implemented within the approved scope, expected failures are
handled, relevant tests and verification pass, API/schema/docs are aligned,
the active plan is current, and no unrelated future work was introduced.
