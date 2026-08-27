# Milestone 12 Plan: Guest Profiles and Occupant Registration

## Status

Planned on 2026-08-27. This document is the implementation contract for the
milestone and must be updated when an approved rule changes.

## Goal

Create reusable guest profiles for reservation contacts and allow the actual
attendees of a reservation to be registered progressively before arrival or by
front-desk staff.

Public reservation creation must remain fast: only one booking contact and the
total guest count are required. Full attendee information is collected later.

## Why profiles and occupants are different

```text
GuestProfile (reusable booking customer)
    └── Reservation (historical booking/contact snapshot)
            └── ReservationOccupant[] (people actually attending)
```

- `GuestProfile` is the resort's reusable customer record and reservation
  history anchor.
- `Reservation` keeps the exact contact details supplied for that booking.
- `ReservationOccupant` belongs only to one reservation and represents an
  actual attendee.

Editing a guest profile must never rewrite old reservation contact snapshots or
occupant records.

The booking contact must not automatically become an occupant. A customer may
book for another person or group without attending.

## Approved customer flow

### Reservation creation

Continue requiring only:

- Booking contact first and last name
- Email address
- Phone number
- Package, dates, total guest count, and optional requests

During the same reservation transaction, find or create the corresponding
guest profile and link it to the reservation. Do not require a customer account,
password, or customer JWT.

### Guest-list registration

After creating or looking up a reservation, the customer frontend offers a
guest-list form. The booking contact may submit a partial list and return later
to replace it as details become available.

Public guest-list access uses the existing unpredictable booking reference plus
matching normalized contact email. Both values are required and the route is
rate-limited. Do not add another token/session system in this milestone.

The frontend should ask whether the booking contact is attending and may prefill
one occupant client-side. The backend does not assume that answer.

### Front desk

Authorized staff can review completion and replace the guest list for active
reservations. This supports phone bookings, walk-in corrections, and collection
of missing names during arrival.

## Registration completeness

- An occupant list may be empty or partial before arrival.
- Registered occupants cannot exceed the reservation's snapshotted
  `guestCount`.
- `registeredCount` is the number of saved occupants.
- `expectedCount` is the reservation's `guestCount`.
- `complete` is `registeredCount === expectedCount`.
- The API reports completeness but does not block reservation creation or status
  confirmation.
- Cancelled and rejected reservations cannot accept new guest-list changes.
- Check-in enforcement belongs to the later check-in/check-out milestone.

This lets day-tour operations remain lightweight while still supporting a full
overnight guest manifest. The resort can later require completeness at check-in
without changing this data model.

## Proposed data model

### `GuestProfile`

| Field                    | Rule                                               |
| ------------------------ | -------------------------------------------------- |
| `id`                     | UUID primary key                                   |
| `firstName`              | Required, maximum 100 characters                   |
| `lastName`               | Required, maximum 100 characters                   |
| `email`                  | Required normalized lowercase email                |
| `phone`                  | Required normalized phone value                    |
| `address`                | Optional single text value, maximum 500 characters |
| `createdAt`, `updatedAt` | Timestamp fields                                   |

Relationships:

- One guest profile has many reservations.
- `Reservation.guestProfileId` is required after migration/backfill.
- Deleting a profile with reservations is restricted. No profile deletion route
  is included in this milestone.

Identity matching uses the composite pair `(email, phone)`, not name alone.
Create a unique constraint on normalized email plus normalized phone.

Reasons:

- Names are not unique.
- Email alone can be shared by a family.
- Phone numbers can change or be reused.
- Requiring both values minimizes accidental profile merging while still
  recognizing normal repeat customers.

If either contact value changes, a later reservation may produce another
profile. Staff profile merging is explicitly deferred; preserving two records is
safer than silently joining different people.

When an existing profile is matched during public booking, do not overwrite its
canonical name or address from unauthenticated input. Continue snapshotting the
newly submitted contact fields on the reservation.

Normalize phones in one shared function by trimming, removing ordinary display
separators, preserving an optional leading `+`, and rejecting values that do not
contain 7 to 15 digits. Store display formatting only in reservation snapshots
when needed.

### `ReservationOccupant`

| Field                    | Rule                             |
| ------------------------ | -------------------------------- |
| `id`                     | UUID primary key                 |
| `reservationId`          | Required owner foreign key       |
| `firstName`              | Required, maximum 100 characters |
| `lastName`               | Required, maximum 100 characters |
| `category`               | `ADULT` or `MINOR`               |
| `dateOfBirth`            | Optional calendar date           |
| `email`                  | Optional normalized email        |
| `phone`                  | Optional normalized phone        |
| `createdAt`, `updatedAt` | Timestamp fields                 |

Use a cascade from reservation to occupants. Index `reservationId`. Do not add a
global uniqueness constraint because the same person may appear in multiple
reservations.

`dateOfBirth` is optional because ordinary booking and capacity calculations do
not require it. When supplied, reject future dates and validate the category as
of the reservation `startDate`: a guest under 18 must be `MINOR`, while a guest
18 or older must be `ADULT`. Calculate age when needed; never store a separate
age column because it becomes stale.

Do not collect government ID numbers, ID images, health data, nationality, or
emergency-contact information until a confirmed operational or legal
requirement exists. These are sensitive fields and are not currently needed for
booking capacity or check-in identity by name.

## Existing-reservation backfill

The migration must preserve existing reservations:

1. Normalize each existing reservation's contact email and phone.
2. Create one guest profile for every distinct normalized email/phone pair.
3. Link each reservation to the matching profile.
4. Make `Reservation.guestProfileId` non-null only after every row is linked.
5. Add the foreign key, index, and composite guest-profile uniqueness
   constraint.

No occupant should be invented during backfill. Existing reservations begin
with an empty, incomplete occupant list.

The migration must be tested against multiple reservations sharing the same
contact pair and against contacts that share only an email.

## Staff permissions

Add:

- `guests:read` — search profiles, view personal details, reservation history,
  and occupant lists
- `guests:update` — correct canonical guest details and replace reservation
  occupant lists

Recommended initial role assignment:

| Role         | `guests:read` | `guests:update` |
| ------------ | ------------- | --------------- |
| `SUPERADMIN` | Yes           | Yes             |
| `ADMIN`      | Yes           | Yes             |
| `MANAGER`    | Yes           | Yes             |
| `FRONT_DESK` | Yes           | Yes             |

Public guest-list routes remain public at the framework level but require the
booking-reference/email proof inside the service.

## Proposed staff routes

All paths are relative to `/api/v1`.

| Method  | Route                         | Permission      | Purpose                                |
| ------- | ----------------------------- | --------------- | -------------------------------------- |
| `GET`   | `/guests`                     | `guests:read`   | Search and paginate guest profiles     |
| `GET`   | `/guests/:id`                 | `guests:read`   | View profile and reservation summaries |
| `PATCH` | `/guests/:id`                 | `guests:update` | Correct canonical personal details     |
| `GET`   | `/reservations/:id/occupants` | `guests:read`   | View registration progress and list    |
| `PUT`   | `/reservations/:id/occupants` | `guests:update` | Replace the complete occupant list     |

Guest search supports name, email, and phone with standard `page` and `limit`
pagination. Reservation summaries should expose reference, package name, dates,
guest count, status, total amount, and created date—not internal assignment or
audit internals.

## Proposed public routes

| Method | Route                                   | Purpose                                        |
| ------ | --------------------------------------- | ---------------------------------------------- |
| `POST` | `/public/reservations/occupants/lookup` | Retrieve the current guest list and completion |
| `PUT`  | `/public/reservations/occupants`        | Replace the complete guest list                |

Both request bodies contain `bookingReference` and `email`. The update body also
contains `occupants`. Keeping email in a POST/PUT body avoids placing personal
information in URLs and ordinary access logs.

Public and staff updates use the same occupant validation and replacement
service. Controllers only supply different authorization evidence.

Example response:

```json
{
  "bookingReference": "MUNI-0123456789ABCDEF",
  "expectedCount": 4,
  "registeredCount": 2,
  "complete": false,
  "occupants": [
    {
      "id": "uuid",
      "firstName": "Maria",
      "lastName": "Santos",
      "category": "ADULT",
      "dateOfBirth": null,
      "email": "maria@example.com",
      "phone": "+639171234567"
    },
    {
      "id": "uuid",
      "firstName": "Ana",
      "lastName": "Santos",
      "category": "MINOR",
      "dateOfBirth": "2015-04-12",
      "email": null,
      "phone": null
    }
  ]
}
```

Replacement accepts no client-provided occupant IDs. Each successful update
replaces the complete desired list and returns newly persisted IDs. Stable
per-occupant editing is unnecessary for this milestone and would add routes and
conflict rules without improving the current form workflow.

## Reservation API changes

- Public reservation creation finds or creates a guest profile inside the
  existing reservation transaction and saves `guestProfileId`.
- Reservation contact fields remain required snapshots.
- Public reservation creation and lookup responses gain an
  `occupantRegistration` summary but do not automatically return full occupant
  details.
- Staff reservation detail responses may include the registration summary;
  full occupant details remain available through the dedicated occupant route.
- Staff reservation list responses include counts only to avoid unnecessarily
  returning personal data in bulk.

## Profile update rules

- Staff may edit first name, last name, email, phone, and address.
- At least one field must be provided.
- Email and phone are normalized at the boundary.
- A conflicting normalized email/phone pair returns HTTP 409.
- Profile changes do not alter reservation contact snapshots.
- Profile changes do not alter occupant records.
- Every successful change records safe before/after fields in the audit log.
- Profile email and phone values must not be written into ordinary audit
  details. Audit details should identify which fields changed, not their values.

## Occupant replacement rules

- Validate every occupant with Zod.
- Trim names and normalize optional contact values.
- Treat `dateOfBirth` as optional, reject future dates, and validate it against
  `category` using the reservation start date rather than today's date.
- Reject more occupants than `reservation.guestCount`.
- Reject updates for `REJECTED` and `CANCELLED` reservations.
- Allow an empty list so an incorrect draft list can be cleared.
- Replace occupants transactionally so readers never see a partially updated
  list.
- Serialize concurrent replacements for the same reservation with a
  transaction-scoped PostgreSQL advisory lock or an equivalent existing
  reservation lock helper.
- Audit only reservation ID, before/after counts, and completeness. Do not put
  occupant names, birth dates, or contact information into audit details.

## Privacy and security

- Guest routes are staff-only and permission-protected.
- Public lookup/update requires exact normalized email plus booking reference.
- Public routes use the existing public-reservation throttling strategy.
- Return the same not-found response for a missing reference and mismatched
  email so the API does not reveal which value was correct.
- Do not log request bodies for guest or occupant routes.
- Do not expose one reservation's occupants through another reservation.
- Do not expose guest profile IDs or unrelated reservation history through
  public responses.
- Return occupant birth dates only through the matching public reservation flow
  or staff routes protected by `guests:read`.
- Apply normal retention/deletion policy later; do not implement destructive
  privacy workflows without an approved business policy.

## Audit events

- `guest.profile_created` when a new booking contact profile is created
- `guest.profile_updated` when staff correct canonical details
- `reservation.occupants_replaced` for staff or public replacement

Profile matching alone should not create a separate event. Reservation creation
already records the booking event. Audit details must exclude names, emails,
phones, addresses, birth dates, and occupant arrays.

## Error behavior

- `400 Bad Request`: validation failure, occupant count exceeds expected count,
  invalid phone, future/inconsistent birth date, or inactive reservation update
- `401 Unauthorized`: missing/invalid staff access token
- `403 Forbidden`: missing staff permission
- `404 Not Found`: profile not found or public reservation proof does not match
- `409 Conflict`: guest identity pair already belongs to another profile or
  concurrent replacement conflict
- `429 Too Many Requests`: public lookup/update throttled

Use the existing standard error response shape and Swagger error decorators.

## Suggested feature structure

```text
src/guests/
  dto/
    guests.dto.ts
    occupants.dto.ts
  guests.controller.ts
  guests.service.ts
  occupants.controller.ts
  occupants.service.ts
  guest-normalization.ts
  guests.module.ts
```

Keep profile queries in `GuestsService` and reservation-owned attendee rules in
`OccupantsService`. The reservations module calls a small exported profile
matching service during creation. If this creates a circular module dependency,
extract only the profile matching operation into a narrow shared provider;
never use `forwardRef` merely to hide the cycle.

## Incremental implementation and commit boundaries

### Part 1: Guest profile persistence and backfill

- Add `GuestProfile` and `Reservation.guestProfileId`.
- Implement and test email/phone normalization.
- Write the safe existing-reservation backfill migration.
- Add `guests:read` and `guests:update` permissions and seed assignments.
- Update reservation creation to find/create and link profiles while preserving
  snapshots.
- Add unit and migration-focused tests.

Suggested commit:

```text
feat(guests): add reservation contact profiles
```

### Part 2: Staff guest profile API

- Add guest list, detail/history, and update routes.
- Add Zod DTOs, permissions, privacy-safe audit events, Swagger, unit tests, and
  e2e tests.

Suggested commit:

```text
feat(guests): add staff profile management
```

### Part 3: Occupant persistence and staff workflow

- Add `ReservationOccupant` and category enum.
- Implement shared registration summary and transactional replacement rules.
- Add staff list/replace routes with permissions, audit, Swagger, and tests.

Suggested commit:

```text
feat(occupants): add reservation guest registration
```

### Part 4: Public guest-list workflow

- Add proof-based public lookup and replacement routes.
- Reuse booking-reference/email normalization and throttling.
- Add privacy, count, inactive-reservation, and cross-reservation e2e coverage.
- Add registration summaries to existing reservation responses.

Suggested commit:

```text
feat(occupants): add public guest list management
```

### Part 5: Integration and milestone hardening

- Update Swagger success/error examples.
- Update `docs/routes.md`, `docs/frontend-integration-guide.md`, and deployment
  migration instructions.
- Add the completed `docs/12-guest-profiles-and-occupants.md` record.
- Run Prisma validation/generation, migration status, unit/e2e tests, lint,
  formatting, build, Swagger generation, and deployment verification.

Suggested commit:

```text
docs(guests): complete profile and occupant integration
```

Stop after each part for review and commit before continuing.

## Testing requirements

- Repeated bookings with the same normalized email and phone reuse one profile.
- Same email with a different phone does not silently merge profiles.
- Public booking cannot overwrite canonical profile details.
- Existing reservations are correctly backfilled.
- Profile updates do not change reservation snapshots.
- Public proof mismatch returns the same 404 behavior as an unknown reference.
- Partial, complete, empty, and over-capacity occupant lists behave correctly.
- Optional birth dates are checked against adult/minor category on the
  reservation start date, including guests turning 18 on that date.
- Cancelled/rejected reservations reject occupant changes.
- Concurrent occupant replacements do not leave mixed lists.
- Occupant contact data is absent from audit details and ordinary logs.
- Staff permissions and public throttling are enforced.
- Swagger contains request, success, and standard error examples.

## Definition of done

- Every reservation is linked to one reusable guest profile.
- Public reservation creation still requires only one contact.
- Existing reservation contact snapshots remain intact.
- Staff can securely search, view, and correct guest profiles.
- Customers and staff can progressively manage actual occupants.
- Registration progress clearly reports expected, registered, and complete.
- No reservation can contain more occupants than its guest count.
- No customer account or extra public authentication system is introduced.
- Personal data is excluded from audit details and ordinary logs.
- Migration and all repository validation gates pass.
- Frontend and deployment documentation matches the implemented contract.

## Deferred

- Customer accounts and customer JWT authentication
- Dedicated expiring guest-list links and notifications
- Guest-profile merge and duplicate-resolution workflow
- Check-in/check-out and completeness enforcement
- Government ID details or uploads
- Required birth dates, nationality, health, and emergency-contact data
- Privacy retention, anonymization, and deletion workflows
- Payments, deposits, refunds, and receipts

## Decision log

### 2026-08-27

- Guest profiles are implemented before payments so reservations and future
  payments have a reusable customer identity.
- Only the booking contact is required during reservation creation.
- Other attendees are collected progressively as reservation occupants.
- Booking contacts are not automatically occupants.
- Public guest-list access reuses booking reference plus matching email.
- Occupant replacement is list-based instead of per-person CRUD.
- Occupant birth date is optional; when supplied, it must agree with the
  adult/minor category as of the reservation start date.
- Profile matching requires normalized email and phone together.
- Reservation contact details remain immutable historical snapshots.
- Sensitive fields without a current operational requirement are deferred.
