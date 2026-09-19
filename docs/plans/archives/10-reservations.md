# Milestone 10: Reservations and Unit Assignment

## Goal

Allow customers to check availability, create and retrieve reservations without
accounts, while allowing authorized resort staff to manage the reservation and
assign physical accommodation units safely.

## Public workflow

| Method | Route                                 | Purpose                         |
| ------ | ------------------------------------- | ------------------------------- |
| `GET`  | `/public/packages/:slug/availability` | Check date and guest capacity   |
| `POST` | `/public/reservations/quote`          | Preview availability and price  |
| `POST` | `/public/reservations`                | Create a pending reservation    |
| `POST` | `/public/reservations/lookup`         | Retrieve by reference and email |

Public creation runs availability checking and insertion in one transaction.
PostgreSQL advisory locks serialize bookings that compete for the same day-tour
date or accommodation type. Booking references contain 64 random bits and are
stored with a unique constraint.

Lookup uses `POST` so customer email addresses do not appear in URLs or routine
access logs. Both normalized email and booking reference must match.

Quotes are non-binding and create no reservation or inventory hold. Creation
reruns availability and pricing transactionally and remains authoritative.

## Capacity and pricing

- All pending and confirmed day-tour reservations consume the shared capacity
  configured in resort settings (initially 100 people per date).
- Basic Day Tour charges every guest the weekday price Monday through Friday or
  weekend price Saturday and Sunday.
- Fixed day-tour packages include their "good for X" guest count. Extra guests
  pay that date's Basic Day Tour entrance price.
- Day tours with cottage requirements check and reserve both shared guest
  capacity and overlapping accommodation-unit capacity for their service day.
- Overnight guests do not pay entrance fees and do not consume day-tour
  capacity.
- Overnight `basePrice` is a nightly rate. `packageSubtotal` is that snapshot
  multiplied by `numberOfNights`; checkout remains exclusive.
- Accommodation-equipped day tours and overnight stays use snapshotted
  accommodation-type quantities and overlapping reservation dates.
- Reservation dates use an inclusive `startDate` and exclusive `endDate`.
- All applied prices and totals are immutable reservation snapshots represented
  as decimal strings in API responses.

## Staff workflow

| Method  | Route                           | Permission            |
| ------- | ------------------------------- | --------------------- |
| `POST`  | `/reservations`                 | `reservations:create` |
| `GET`   | `/reservations`                 | `reservations:read`   |
| `GET`   | `/reservations/:id`             | `reservations:read`   |
| `PATCH` | `/reservations/:id/status`      | `reservations:update` |
| `PATCH` | `/reservations/:id/notes`       | `reservations:update` |
| `PUT`   | `/reservations/:id/assignments` | `reservations:assign` |

Staff creation accepts the public creation request shape and runs the same
transactional availability, pricing, deposit, deadline, and guest-profile
logic. Its `201` response is the full staff detail shape, and its audit event is
attributed to the authenticated staff user. Superadmin, Admin, Manager, and
Front Desk receive `reservations:create` by default.

Status transitions are deliberately limited:

```text
PENDING   -> CONFIRMED | REJECTED | CANCELLED | EXPIRED
CONFIRMED -> CANCELLED
REJECTED  -> terminal
CANCELLED -> terminal
EXPIRED   -> terminal
```

Repeating the current status is idempotent. Internal notes are staff-only and
their contents are never copied into audit details.

## Physical unit assignment

Assignment updates replace the complete desired set and may be partial while a
reservation is pending. Confirmed overnight reservations must retain every
required unit. Units must be active, match the required accommodation type,
and remain within the snapshotted quantity.

Assignments copy reservation dates. A PostgreSQL `btree_gist` exclusion
constraint prevents one physical unit from having overlapping blocking date
ranges. Application advisory locks provide a clear conflict response, while the
constraint remains the final integrity guarantee. Rejection or cancellation
marks existing assignments as nonblocking.

## Privacy and auditing

- Public responses never expose internal notes or other customers.
- Creation and lookup are rate-limited.
- Audit events cover creation, status, notes, and assignments.
- Customer names, email, phone, requests, note text, and lookup credentials are
  excluded from audit details.

## Verification

- Unit tests cover capacity, pricing snapshots, status transitions, note
  privacy, and physical assignments.
- End-to-end tests cover public validation and normalization, permission
  boundaries, staff routes, assignment validation, and Swagger examples.
- The production build, lint, unit suite, end-to-end suite, Prisma generation,
  and migration status are part of the release checklist.

## Deferred

- Check-in/check-out operations
- Customer-driven modification or cancellation
- Temporary payment holds
- Holiday/special-date pricing beyond weekday/weekend rules
- Email/SMS notifications and offline synchronization

Deposit expiration, private payment proofs, and automatic confirmation now
belong to [Milestone 14](./14-reservation-deposits-and-payment-proofs.md).
