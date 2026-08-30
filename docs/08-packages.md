# Milestone 8: Packages

## Goal

Allow the resort to define customer-facing packages without assigning physical
units or implementing reservations prematurely.

## Package types and pricing

### Basic day tour

- Uses `DAY_TOUR` and `PER_PERSON`.
- Uses `weekdayPricePerGuest` from Monday through Friday.
- Uses `weekendPricePerGuest` on Saturday and Sunday.
- Does not use `basePrice`; its price is calculated per guest.
- May optionally require day-use accommodations such as cottages.
- Does not use `includedGuests`.
- Does not use `maxGuests`; reservations share the resort-wide day-tour limit.
- May have an empty inclusion list.

### Bundled day-tour package

- Uses `DAY_TOUR` and `FIXED`.
- `basePrice` covers the number stored in `includedGuests` (the package's
  "good for" count).
- Extra guests pay the applicable Basic Day Tour weekday or weekend entrance
  price when a reservation is priced.
- Has no separate `maxGuests`; all its guests count toward the shared daily
  day-tour capacity.
- May optionally require day-use accommodations such as cottages.

### Overnight package

- Uses `OVERNIGHT` and `FIXED`.
- `basePrice` is the fixed price per night. A reservation multiplies it by the
  number of nights between check-in and the exclusive checkout date.
- Does not use `includedGuests`; entrance is free for every overnight guest.
- Requires `maxGuests` from 1 through 100 as the package's overnight capacity.
- Requires one or more accommodation-type quantities.
- Never references specific physical units.

Prices are stored as PostgreSQL `Decimal(12,2)` and represented as strings in
JSON so clients do not introduce floating-point rounding errors.

## Lifecycle and rules

Packages use `DRAFT`, `ACTIVE`, and `INACTIVE`. Any active package with
accommodation requirements requires every type to be active and to have at
least the required quantity of active physical units. Accommodation inventory
cannot be made unavailable while an active package depends on it.

An overnight package's maximum guest count cannot exceed the combined
accommodation capacity. The same accommodation type cannot appear twice in one
package.

## Inclusions

Inclusions are optional ordered text entries such as `Swimming pool access`.
Their array order is persisted through a numeric database position. Supplying
`inclusions` or `requirements` during an update replaces that complete list.

## Staff routes

| Method | Route                  | Permission        |
| ------ | ---------------------- | ----------------- |
| POST   | `/api/v1/packages`     | `packages:create` |
| GET    | `/api/v1/packages`     | `packages:read`   |
| GET    | `/api/v1/packages/:id` | `packages:read`   |
| PATCH  | `/api/v1/packages/:id` | `packages:update` |

Staff listing supports search, type and status filters, and pagination.

## Public routes

| Method | Route                           | Purpose                |
| ------ | ------------------------------- | ---------------------- |
| GET    | `/api/v1/public/packages`       | List active packages   |
| GET    | `/api/v1/public/packages/:slug` | View an active package |

Public responses omit internal lifecycle timestamps/status and physical unit
identifiers. Listing supports type filtering and pagination.

## Default permissions

- `SUPERADMIN`: all package permissions
- `ADMIN`: read, create, and update
- `MANAGER`: read, create, and update
- `FRONT_DESK`: read

Existing customized roles are preserved by the seed. The system-managed
superadmin role receives all defined permissions.

## Audit events

- `PACKAGE_CREATED`
- `PACKAGE_UPDATED`

## Deferred

- Reservation creation and package snapshots
- Date-based availability and physical unit assignment
- Adult and child guest categories
- Holiday and special-date pricing
- Seasonal pricing, promotions, and media
- Add-ons, payments, and deposits
