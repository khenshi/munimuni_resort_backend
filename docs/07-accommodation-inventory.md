# Milestone 7: Accommodation Inventory

## Goal

Provide the accommodation inventory foundation required by future packages and
reservations without introducing a generic inventory engine.

## Data model

- `AccommodationType` describes a category such as Deluxe Room or Family
  Cottage and owns the shared guest capacity and amenities.
- `AccommodationUnit` identifies a physical resource such as `D-01` and belongs
  to exactly one accommodation type.
- `Amenity` is a reusable catalog entry assigned to accommodation types through
  `AccommodationTypeAmenity`.

Accommodation types use `ACTIVE` and `INACTIVE`. Units use `ACTIVE`, `INACTIVE`,
and `MAINTENANCE`. Records are made inactive instead of being deleted.

## Business rules

- Type names, unit codes, and amenity names are unique.
- Unit codes are normalized to uppercase.
- `maxGuests` must be between 1 and 100.
- A type is created as inactive because it has no units yet.
- A type requires at least one active unit before activation.
- The last active unit of an active type cannot be deactivated, moved, or placed
  into maintenance. Deactivate the type first when this is operationally needed.
- Only existing active amenities may be newly assigned to a type.
- The public catalog returns only active types with at least one active unit and
  hides inactive amenities.

## Staff routes

All staff routes require an access token and the indicated accommodation
permission.

| Method | Route                              | Permission              |
| ------ | ---------------------------------- | ----------------------- |
| POST   | `/api/v1/amenities`                | `accommodations:create` |
| GET    | `/api/v1/amenities`                | `accommodations:read`   |
| PATCH  | `/api/v1/amenities/:id`            | `accommodations:update` |
| POST   | `/api/v1/accommodation-types`      | `accommodations:create` |
| GET    | `/api/v1/accommodation-types`      | `accommodations:read`   |
| GET    | `/api/v1/accommodation-types/:id`  | `accommodations:read`   |
| PATCH  | `/api/v1/accommodation-types/:id`  | `accommodations:update` |
| POST   | `/api/v1/accommodation-units`      | `accommodations:create` |
| GET    | `/api/v1/accommodation-units`      | `accommodations:read`   |
| GET    | `/api/v1/accommodation-units/:id`  | `accommodations:read`   |
| PATCH  | `/api/v1/accommodation-units/:id`  | `accommodations:update` |

Lists support pagination and relevant search/status filters. Swagger contains
the exact request schemas, response schemas, errors, and success examples.

## Public route

| Method | Route                                | Authentication |
| ------ | ------------------------------------ | -------------- |
| GET    | `/api/v1/public/accommodation-types` | Public         |

This is a catalog route only. It does not promise date-based availability and
does not expose physical unit records.

## Default permissions

- `SUPERADMIN`: all accommodation permissions
- `ADMIN`: read, create, and update
- `MANAGER`: read, create, and update
- `FRONT_DESK`: read

Seed defaults initialize new roles. Existing customized roles remain unchanged,
except that the system-managed superadmin role receives all defined permissions.

## Audit events

- `AMENITY_CREATED`, `AMENITY_UPDATED`
- `ACCOMMODATION_TYPE_CREATED`, `ACCOMMODATION_TYPE_UPDATED`
- `ACCOMMODATION_UNIT_CREATED`, `ACCOMMODATION_UNIT_UPDATED`

## Deferred

- Packages and prices
- Reservation availability and unit assignment
- Day-tour space rules
- Images and media storage
- Cleaning and maintenance work orders
- Seasonal and per-unit pricing
