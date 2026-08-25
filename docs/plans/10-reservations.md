# Milestone 10 Plan: Reservations and Unit Assignment

## Status

In progress. Package rules and reservation persistence are deployed. Public
availability, concurrency-safe creation, price snapshots, and reference-plus-
email lookup are implemented. Staff listing, controlled status transitions, and
internal notes are implemented. Physical unit assignment is implemented and
awaiting migration deployment.

## Goal

Allow customers to reserve an available package without an account and allow
resort staff to manage the reservation and assign specific physical units.

## Customer workflow

1. Select an active package.
2. Select the applicable date or check-in/check-out dates.
3. Enter guest counts and personal details.
4. Confirm the package price and inclusions.
5. Create the reservation without logging in.
6. Receive a booking reference.
7. Retrieve the reservation using booking reference plus email.

Customers reserve package requirements, not unit numbers.

## Staff workflow

1. Review the new reservation.
2. Confirm or reject it according to the approved business process.
3. Assign available physical units matching each required accommodation type.
4. Change assignments when operationally necessary without changing the
   customer's original package snapshot.
5. Continue into future check-in/check-out and payment workflows.

## Proposed scope

- Public availability check by package and dates
- Public reservation creation without customer authentication
- Secure booking reference generation
- Public lookup using booking reference and normalized email
- Guest contact and party-size details
- Package price, inclusion, and accommodation-requirement snapshots
- Reservation status lifecycle
- Staff reservation list, details, search, and filters
- Assignment of specific physical units
- Assignment replacement before check-in
- Database-level overlap protection strategy
- Staff permissions and audit events
- Prisma migration, Zod DTOs, Swagger, unit tests, and end-to-end tests

## Approved package and pricing rules

- The resort has one shared day-tour capacity of 100 guests per service date.
  Guests from Basic Day Tour and bundled day-tour reservations all consume this
  capacity. Package guests are not excluded from the count.
- Basic Day Tour uses per-person pricing with separate weekday and weekend
  entrance prices. Monday through Friday use the weekday price; Saturday and
  Sunday use the weekend price.
- A bundled day-tour package has a fixed `basePrice` and an `includedGuests`
  value representing "good for X guests." Guests beyond that count pay the
  applicable Basic Day Tour entrance price.
- Day-tour packages have no individual maximum guest count. Availability is
  governed by the shared daily capacity.
- Overnight packages have a fixed price and a required `maxGuests` constrained
  by their accommodation requirements. Every valid overnight guest receives
  free entrance and overnight guests do not consume the day-tour capacity.
- Holidays initially follow their normal weekday/weekend classification.
- Reservation records snapshot every price used, guest counts, extra-guest
  charges, and totals so later package edits cannot change historical totals.

## Incremental implementation

1. Package rule adjustment: nullable package fields, weekday/weekend Basic Day
   Tour prices, bundled day-tour rules, overnight entrance rules, migration,
   tests, and documentation.
2. Reservation persistence and API contracts.
3. Concurrency-safe day-tour and accommodation availability.
4. Public reservation creation and booking-reference lookup.
5. Staff reservation review and status management.
6. Physical accommodation-unit assignment.
7. End-to-end tests, frontend documentation, and deployment migration.

## Availability model

Availability is calculated at the accommodation-type level, whether or not
physical units have already been assigned.

Example:

```text
Active Deluxe Room units:                  3
Already consumed by overlapping bookings: 1
Package requirement:                       2
Reservation can proceed:                  yes
```

Every reservation consumes the quantities copied from its package snapshot.
Counting only assigned units would allow overbooking when staff have not yet
completed assignments.

## Proposed data relationships

```text
Reservation
  ├── ReservationGuest/Contact details
  ├── ReservationPackageSnapshot
  ├── ReservationAccommodationRequirement
  └── ReservationUnitAssignment ── AccommodationUnit
```

The exact snapshot representation will be selected during planning. Structured
columns should be used for fields needed in availability and reporting; JSON
may be used only for display-only historical details when appropriate.

## Persistence decisions

- `startDate` is inclusive and `endDate` is exclusive. A day tour occupies one
  date, so its stored end date will be the following day. This makes every
  overlap query use the same rule.
- The booking contact is stored directly on `Reservation`; a separate customer
  or guest-account table is unnecessary for one contact per booking.
- Package name, type, pricing mode, applied prices, included-guest count,
  inclusions, and accommodation requirements are snapshotted at creation.
- Inclusion and accommodation snapshots use child tables because they are
  ordered/queryable data. Display-only JSON is not needed.
- Monetary snapshots use `Decimal(12,2)` and API responses expose them as
  strings.
- `internalNotes` is stored separately and is intentionally absent from the
  public response contract.
- Physical unit assignments are deliberately not included in this persistence
  part; they will receive their own constraints in the assignment part.

## Important rules

- A customer account is not required.
- Booking lookup requires both the reference and matching email.
- The reservation stores historical package name, price, inclusions, and
  requirements so future package edits do not rewrite history.
- Pending and confirmed reservations consume availability. Cancelled and
  rejected reservations release it.
- A unit assignment must match the required accommodation type.
- The number of assigned units cannot exceed the reservation requirement.
- One physical unit cannot be assigned to overlapping reservations.
- Inactive or maintenance units cannot receive new assignments.
- Cancellation releases consumed availability.
- Reservation creation and availability protection must be concurrency-safe.
- Unit assignments copy the reservation dates and use a PostgreSQL exclusion
  constraint as the final overlap guarantee.
- Assignment updates replace the complete desired set and may be partial.

## Security and privacy

- Public responses must not expose other guests or internal notes.
- Booking references must be unpredictable, not sequential IDs.
- Email and booking-reference lookup should be rate-limited.
- Staff-only notes must remain separate from customer-visible fields.
- Guest personal data must not be written to ordinary request logs or audit
  details unnecessarily.

## Deferred to later milestones

- Online payments and refunds
- Check-in and check-out
- Occupant registration
- Cleaning and maintenance work orders
- Customer accounts
- Offline synchronization
- Email and SMS notifications
- Promotions and coupons

## Open decisions

- Exact reservation statuses and allowed transitions
- Whether reservations are instantly confirmed or require staff approval
- When specific units are normally assigned
- Whether customers may request a particular unit
- Check-in/check-out times and timezone rules
- How day tours represent their service period
- Deposit requirements and payment deadlines
- Rules for modifications, cancellation, and no-shows
- Whether temporary availability holds are required before payment

## Decision log

### 2026-08-19

- Public customers can reserve without logging in.
- Customers reserve packages composed of accommodation-type quantities.
- Resort staff assign specific physical units.
- Availability must consume package requirements before physical assignment.
- Public reservation lookup uses booking reference plus email.
- Renumbered from Milestone 8 after Role and Permission Administration was
  prioritized.

### 2026-08-21

- Renumbered from Milestone 9 because Equipment Inventory was prioritized before
  reservations.

### 2026-08-25

- One 100-person daily capacity covers all day-tour reservations.
- Basic entrance has weekday and weekend per-person prices.
- Fixed day-tour packages are "good for X" and charge the applicable Basic Day
  Tour entrance price for extra guests.
- Overnight guests receive free entrance and use separate accommodation-based
  capacity.
