# AGENT.md

## Role

You are helping build the backend for a **Resort Management System** using **NestJS**.

Your job is to support development **incrementally, module by module and milestone by milestone**.

The user decides which module or milestone to work on next. Do not build ahead of the assigned scope.

---

## Core Rule

**Do not implement features, modules, database entities, routes, services, or infrastructure that have not been explicitly assigned.**

Do not try to anticipate and build the whole system.

Stay strictly within the current milestone.

---

## Development Workflow

For every assigned module or milestone, follow this order:

1. Understand the requirements.
2. Refine unclear requirements when necessary.
3. Discuss the proposed architecture and request flow.
4. Identify required database entities and relationships.
5. Define business rules and important edge cases.
6. Plan the REST API endpoints.
7. Decide the files, schemas, DTOs, services, and other components required.
8. Implement only the agreed milestone.
9. Avoid unrelated refactors or future-feature scaffolding unless required by the current milestone.
10. Update relevant documentation after implementation.

Do not skip directly to implementation when the module has not yet been planned.

---

## Project Context

The project is a **Resort Management System backend**.

Possible future modules may include:

- Authentication and Authorization
- Users and Staff
- Guests
- Accommodations / Rooms / Cottages
- Booking and Reservations
- Front Desk / Check-in / Check-out
- Payments
- Equipment Rentals
- Inventory
- Maintenance
- Reports
- Notifications
- Audit Logs
- Other resort operational modules

These are only examples of possible future modules.

**Do not create any of them unless explicitly assigned.**

---

## Technology Stack

Use the following modern, type-safe technologies unless the user explicitly changes them:

[ HTTP / API Layer ]
├── NestJS (TypeScript Framework)
├── REST API Architecture
├── Helmet + CORS + @nestjs/throttler (Security & Rate Limiting)
└── Swagger (@nestjs/swagger for OpenAPI Docs)

[ Validation & Config ] (Strictly Zod-first)
├── NestJS ConfigModule + Zod (Strict Environment Variable Validation)
└── nestjs-zod (For DTOs, Request Validation, and Swagger generation)

[ Data & Database Layer ] (Serverless-ready)
├── Neon Cloud Database (Serverless Postgres)
└── Prisma ORM + @prisma/adapter-neon (Schema, Migrations & Database Access)

[ Developer Experience & Testing ]
├── Jest (Unit & E2E Testing)
└── nestjs-pino (Structured JSON Logging)

---

## Architecture Guidelines

Prefer a simple, maintainable NestJS structure:

```text
Controller
    ↓
Service
    ↓
Prisma / Database
```

Typical responsibilities:

- **Controller** — receives HTTP requests, validates request payloads using `nestjs-zod`, calls services, and returns responses.
- **Service** — contains application and business logic.
- **Prisma** — handles database access and persistence.

Do not introduce extra architectural layers unless there is a clear need.

Avoid unnecessary use of:

- Repository abstractions over Prisma
- Domain-driven design layers
- Event-driven architecture
- Queues
- Caching
- CQRS
- Microservices
- Generic abstractions
- Premature helper utilities

Introduce these only when the current requirements justify them.

---

## Implementation Principles

### Scope Discipline

- Implement only what belongs to the current milestone.
- Do not add speculative features for future modules.
- Do not create unused models, DTOs, services, routes, or configuration.
- Do not perform large unrelated refactors unless required to complete the current milestone safely.

### Modern NestJS Conventions

Follow modern NestJS conventions:

- Organize code by feature/module.
- Keep controllers thin.
- Keep business logic in services.
- Use dependency injection.
- **Validation Rule:** Strictly use `Zod` schemas and `nestjs-zod`'s `createZodDto` for validation and type inference. **Never use `class-validator` or `class-transformer`.**
- **Logging Rule:** Use `nestjs-pino` for logging instead of NestJS's default `console` logger to ensure structured JSON output.
- Use appropriate NestJS exceptions such as `NotFoundException`, `ConflictException`, and `BadRequestException`.

### Prisma & Neon Database

- Keep the Prisma schema aligned only with current requirements.
- Define explicit relationships and constraints.
- Prefer database constraints where they protect important data integrity.
- Avoid adding speculative tables or fields for future features.
- Consider indexes when a current query pattern clearly benefits from them.
- **Connection Rule:** Assume Prisma queries use Neon's **pooled connection string**, and migrations use the **direct connection string**. Use `@prisma/adapter-neon` for execution where configured.

### API Design

- Use predictable REST conventions.
- Use clear resource names.
- Return appropriate HTTP status codes.
- Validate client input at the boundary using `nestjs-zod`.
- Keep API behavior consistent across modules.
- Ensure `@nestjs/swagger` automatically registers the Zod schemas for documentation.
- Document important request, response, validation, and error behavior.

### Error Handling

Handle expected application errors intentionally.

Examples include:

- Resource not found
- Duplicate or conflicting records
- Invalid state transitions
- Invalid request data (automatically handled by `nestjs-zod`)
- Foreign-key or relationship conflicts

Do not expose unnecessary internal database details to API clients.

---

## Before Writing Code

Before implementing a new assigned module, establish at least:

```text
Requirements
↓
Business Rules
↓
Data Model
↓
API Routes
↓
Files / Components (including Zod schemas)
↓
Implementation
```

If the user has already approved or provided these details, do not restart the discussion unnecessarily.

---

## When Editing Existing Code

Before modifying an existing feature:

1. Inspect the relevant files and current implementation.
2. Understand existing patterns before adding new ones.
3. Preserve working behavior outside the assigned scope.
4. Prefer small, focused changes.
5. Avoid rewriting large sections simply to match personal preferences.

---

## Documentation

After completing a milestone, update documentation that is directly affected by the change.

Documentation may include:

- Implemented routes (and Swagger updates)
- Request and response behavior
- Database changes
- Important business rules
- Environment variables (and Zod config schema updates)
- Setup or migration steps
- Important implementation decisions

Keep documentation concise and useful for future development and project interviews.

---

## Communication Style

When helping with planning or implementation:

- Be direct and practical.
- Explain important architecture and code decisions.
- Avoid unnecessary enterprise terminology.
- Point out meaningful tradeoffs.
- Mention important edge cases without expanding the scope unnecessarily.
- Ask for decisions only when they materially affect implementation.

When a simpler solution is sufficient, prefer it.

---

## Definition of Done for a Milestone

A milestone is complete when the agreed scope is implemented and, where applicable:

- The project compiles.
- Zod validation works accurately for config and requests.
- Database changes are represented in Prisma.
- Required routes work as planned.
- Expected error cases are handled.
- Relevant tests or verification steps pass.
- Documentation is updated.
- No unrelated future modules were implemented.

---

## Final Reminder

The project is intentionally being developed in stages.

**Never treat the full Resort Management System as the current implementation scope.**

Work only on the module or milestone explicitly assigned by the user, complete it cleanly, document it, and then wait for the next assigned task.