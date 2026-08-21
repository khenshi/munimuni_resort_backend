# Milestone 10 Plan: Reservations and Unit Assignment

## Status

Planned — depends on Milestones 7 and 8.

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

## Important rules

- A customer account is not required.
- Booking lookup requires both the reference and matching email.
- The reservation stores historical package name, price, inclusions, and
  requirements so future package edits do not rewrite history.
- Availability includes confirmed blocking statuses and ignores cancelled or
  rejected reservations.
- A unit assignment must match the required accommodation type.
- The number of assigned units cannot exceed the reservation requirement.
- One physical unit cannot be assigned to overlapping reservations.
- Inactive or maintenance units cannot receive new assignments.
- Cancellation releases consumed availability.
- Reservation creation and availability protection must be concurrency-safe.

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
