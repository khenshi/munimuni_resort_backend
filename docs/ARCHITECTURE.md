# System Architecture

## Shape

The application is a modular NestJS REST API serving a customer booking site
and an authenticated staff application. `AppModule` composes feature modules;
controllers own HTTP concerns, services own business rules, Prisma owns
persistence, and Zod DTOs define validation plus OpenAPI contracts.

```text
Customer frontend ─┐
                   ├─ HTTPS/REST ─ NestJS controllers ─ services ─ Prisma/Neon
Staff frontend ────┘                         │
                                             └─ Media service ─ Cloudinary
```

Global guards enforce JWT authentication and permissions unless a route is
explicitly public. Global Zod validation/serialization, throttling, Helmet,
CORS, and structured logging form the HTTP boundary.

## Major modules

- `auth`, `users`, `roles`, `permissions`: staff identity, sessions, and RBAC.
- `audit`, `settings`: security history and mutable resort policies.
- `accommodations`, `packages`, `equipment`, `media`: sellable profiles,
  physical inventory, and image metadata/storage integration.
- `reservations`: public/staff creation, quotes, capacity/pricing snapshots,
  expiration, status management, and accommodation assignment.
- `guests`: reusable guest profiles and reservation-specific occupants.
- `payments`: append-style payment/refund ledger, balances, proof submissions,
  review, and deposit-driven confirmation.
- `health`, `config`, `prisma`, `common`: operational infrastructure.

## Data flow and relationships

- Packages reference accommodation **types** and quantities. Reservations copy
  package, pricing, policy, inclusion, and requirement snapshots so later
  catalog/settings edits do not rewrite historical bookings.
- Reservations link one contact guest profile to reservation-specific occupants
  and can assign concrete accommodation units. PostgreSQL constraints and
  transaction/advisory locks prevent overlapping blocking assignments/bookings.
- Equipment supports quantity-tracked stock or individually tracked assets;
  individual assets inherit their type gallery in API responses.
- Money is persisted as PostgreSQL decimal and serialized as decimal strings.
  Day-tour capacity is shared; overnight capacity and accommodation overlap are
  evaluated separately. Public quotes are estimates; creation is authoritative.

## Authentication and authorization

Staff login returns a short-lived access JWT for frontend memory and rotates a
hashed refresh token represented by `AuthSession`; the raw refresh token stays
in an `HttpOnly` cookie. Sessions can expire or be revoked per device/all
devices. Roles and permissions are database-backed, route guards enforce
permission keys, and sensitive mutations are audited. Customer booking routes
remain accountless and use booking reference plus normalized email for later
public access.

## Constraints

- Zod-first DTO/config validation; Swagger must match runtime contracts.
- Neon pooled URL at runtime, direct URL for Prisma migrations.
- Cloudinary stores bytes; PostgreSQL stores provider-safe media metadata.
- Existing modular boundaries, transactional reservation rules, immutable
  financial snapshots, and append-only audit/payment history must be preserved.
- Offline-first synchronization and payment-gateway automation are deferred.
