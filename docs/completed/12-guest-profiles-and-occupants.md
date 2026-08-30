# Milestone 12: Guest Profiles and Occupant Registration

## Outcome

Reservations now link to reusable booking-contact profiles while retaining
their historical contact snapshots. Customers and authorized staff can
progressively register the actual attendees without requiring customer
accounts.

## Implemented API

- Staff guest search, detail, and canonical profile correction
- Staff reservation occupant lookup and full-list replacement
- Public occupant lookup and replacement using booking reference plus email
- Registration summaries on public and staff reservation responses
- Swagger success examples and standard error responses

Public proof failures use one generic `404` response and public occupant routes
are rate-limited. Full occupant personal details are excluded from reservation
list and ordinary lookup responses.

## Data and business rules

- `GuestProfile` is matched by normalized email plus phone.
- Reservation contact values remain immutable historical snapshots.
- The booking contact is not automatically an occupant.
- Occupant lists may be empty or partial and cannot exceed `guestCount`.
- Optional birth dates validate `ADULT` or `MINOR` at the reservation start.
- Rejected and cancelled reservations cannot update occupants.
- Concurrent replacements are serialized by a reservation-scoped database lock.
- Audits store counts and completeness, never occupant personal details.

## Permissions

- `guests:read` — profiles, booking history, and occupant lists
- `guests:update` — canonical profile corrections and occupant replacement

Superadmin, Admin, Manager, and Front Desk receive both permissions in the
default seed definitions. Existing customized role assignments remain under
Superadmin control.

## Database migrations

- `20260827030000_guest_profiles`
- `20260827040000_reservation_occupants`

Production and shared environments apply these using
`npm run prisma:migrate:deploy`.

## Verification

The milestone includes unit tests for normalization, matching, privacy,
replacement, counts, status restrictions, and age calculation. End-to-end tests
cover permissions, public proof normalization, validation, response contracts,
rate-limit documentation, and Swagger examples.

## Deferred work

- Customer accounts or customer JWT sessions
- Guest-profile merging
- Check-in completeness enforcement
- Government identification and other sensitive identity documents
- Offline synchronization
