# Agent Instructions

## Project

Backend API for a resort management system used by separate customer-booking
and staff-administration frontends. Stack: Node.js 22–24, TypeScript, NestJS 11,
REST/OpenAPI, Zod through `nestjs-zod`, Prisma 7 with Neon PostgreSQL,
Cloudinary, JWT, Jest, and `nestjs-pino`.

## Working conventions

- Treat this repository—not previous chats—as the source of truth.
- Read `docs/PROJECT_STATE.md` first. Before significant work, also read the
  relevant files linked from `docs/README.md`, plus `docs/ARCHITECTURE.md` and
  `docs/DECISIONS.md` when architecture or business rules are involved.
- Work incrementally within the user-approved milestone. Explain important
  reasoning before implementation; do not build speculative modules.
- Use the existing feature-module structure. Keep controllers thin, business
  logic in services, and shared infrastructure in `common`, `config`, `media`,
  or `prisma` only when it is genuinely cross-cutting.
- Use Zod DTOs and `nestjs-zod`; do not introduce `class-validator` or
  `class-transformer`. Use `nestjs-pino`, not `console`, for application logs.
- Keep REST behavior, Swagger schemas/examples, Prisma models, tests, and docs
  synchronized. Return decimal money as strings and dates in existing formats.
- Preserve unrelated work and avoid large refactors. Never delete/reset data,
  rewrite Git history, commit, push, or change remotes without explicit approval.

## Security and data rules

- Never commit `.env` files, credentials, tokens, database URLs, customer data,
  provider secrets, private keys, or production exports.
- Runtime Prisma uses pooled `DATABASE_URL`; migrations use direct `DIRECT_URL`.
  Use `prisma migrate dev` only for development and `prisma migrate deploy` for
  deployed environments.
- Access JWTs are short-lived; rotating refresh tokens are hashed in
  `AuthSession` and delivered by secure `HttpOnly` cookie. Preserve origin,
  permission, rate-limit, audit, and response-serialization protections.
- Public quotes and availability checks do not hold inventory. Reservation
  creation must recheck rules transactionally. Preserve price/policy snapshots.
- `prisma/demo-seed.ts` contains development fixtures and a known demo password;
  never run the demo seed against a production database.

## Required workflow

1. Inspect relevant implementation, tests, schema/migrations, and docs.
2. Confirm requirements, business rules, data/API impact, and migration needs.
3. Make the smallest focused change using existing patterns.
4. Add or update unit/E2E tests and Swagger examples for contract changes.
5. Run proportionate verification, normally `npm run lint`, `npm test`, and
   `npm run build`; run `npm run test:e2e` for route/contract changes.
6. Update `docs/PROJECT_STATE.md` when current work, blockers, or next tasks
   change. Update architecture/decisions/milestone/integration docs only when
   their durable facts change; avoid duplicating code-obvious details.

Definition of done: behavior is implemented, validation and expected failures
are handled, relevant verification passes, and affected documentation is current.
