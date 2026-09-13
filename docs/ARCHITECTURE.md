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
- `reservations`: quotes, payment-reviewed creation, capacity/pricing snapshots,
  expiration, status management, and accommodation assignment.
- `guests`: reusable guest profiles and reservation-specific occupants.
- `payments`: append-style payment/refund ledger, balances, proof submissions,
  legacy proof review/deposit-driven confirmation, plus combined checkout/proof
  requests, provisional review holds, and staff approval/rejection. Approval
  creates a fully paid confirmed reservation. Unpaid public/staff creation routes
  are retired with 410; settings expose day-tour capacity and configurable stay-time clocks.
- `health`, `config`, `prisma`, `common`: operational infrastructure.

## Data flow and relationships

- Packages reference accommodation **types** and quantities. Reservations copy
  package, pricing, policy, inclusion, and requirement snapshots so later
  catalog/settings edits do not rewrite historical bookings.
- Reservations link one contact guest profile to reservation-specific occupants
  and can assign concrete accommodation units. PostgreSQL constraints and
  transaction/advisory locks prevent overlapping blocking assignments/bookings.
- Combined checkout/payment-proof submission stores a separate versioned booking
  snapshot without creating a reservation or guest profile. Accepted requests
  hold shared day-tour capacity and concrete accommodation units during review.
  Review-held units use `ReservationUnitAssignment` with a payment-request owner;
  the same exclusion constraint protects both review holds and booked units.
  Price/amount/inventory conflicts retain proof for reconciliation without a hold.
- Staff review uses `payments:review`. Approval preserves the request snapshot,
  creates the reservation and verified payment, and changes held-unit ownership
  in one transaction. Rejection releases blocking and retains proof/history.
  Paid-at-creation reservations have no payment deadline; legacy pending bookings
  retain their original deadlines. A composite foreign key links the approved
  request's payment to the same reservation.
- Submission snapshots operating times in version 2 booking snapshots. Approval
  copies clocks to the reservation; settings edits do not change saved schedules.
  Historical rows/version 1 requests use fixed approved rollout defaults. Schedule
  responses resolve booked dates and clock strings to Asia/Manila ISO instants.
- Lifecycle foundation adds actual arrival/departure timestamps and staff links.
  Current physical occupancy has one owner per unit independent of scheduled
  date ranges; no occupancy is inferred from historical bookings. Lifecycle
  response metadata is public only for timestamps; actor IDs remain staff-only.
  Readiness/actions recheck saved schedule, complete occupants, verified balance,
  assignments and current ownership under reservation/sorted unit locks. Arrival
  creates current ownership; departure removes it and retains scheduled blocking.
  Overdue occupancy also protects quote/creation/assignment consumers. Guest,
  ledger, legacy proof and lifecycle changes share the reservation advisory key.
- Equipment supports quantity-tracked stock or individually tracked assets;
  individual assets inherit their type gallery in API responses. Equipment types
  also support PER_INTERVAL rates with a whole-minute interval; legacy PER_HOUR
  remains hourly. Settings expose same-day rental opening/cutoff clocks. Rental
  ownership/ledger foundation links each rental to a stay and type, with separate
  rental charges/payments and versioned rate snapshots. Individual asset ownership
  references historical assignments through composite keys. Rental issuance,
  quantity/inventory mutation guards and stay blockers are now implemented:
  staff-attested full payment and issuance commit together under reservation/type/
  asset locks, and rental-only balances feed departure readiness. Full returns
  release only owned inventory and retain debt; staff charge/payment/void actions
  and prepaid timed extensions share reservation locks. Return assessments and
  retry metadata retain evidence; queue endpoints remain planned.
- Money is persisted as PostgreSQL decimal and serialized as decimal strings.
  Day-tour capacity is shared; overnight capacity and accommodation overlap are
  evaluated separately. Public quotes require full payment but remain estimates; combined submission
  rechecks current pricing and availability.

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
