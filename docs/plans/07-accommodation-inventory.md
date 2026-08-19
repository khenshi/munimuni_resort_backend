# Milestone 7 Plan: Accommodation Inventory

## Status

Planned — requirements are still open for review.

## Goal

Create the inventory foundation for accommodations that may later be included
in packages and assigned to reservations.

## Core concepts

### Accommodation type

A reusable category describing what customers receive, such as `Deluxe Room`,
`Family Cottage`, or `Villa`.

### Accommodation unit

A specific physical resource operated by the resort, such as `Room D-01` or
`Cottage F-02`. Units belong to exactly one accommodation type.

Keeping types and units separate allows packages to require a category while
resort staff retain flexibility to assign a particular physical unit later.

## Proposed scope

- Create, list, view, and update accommodation types
- Create, list, view, and update physical units
- Unique human-readable unit codes
- Type and unit descriptions
- Guest-capacity rules
- Unit operational status
- Basic amenity catalog and type-to-amenity assignments
- Public listing of active accommodation types
- Staff pagination, search, and status filters
- Permissions for accommodation administration
- Audit events for administrative changes
- Prisma migration, Zod DTOs, Swagger, unit tests, and end-to-end tests

## Proposed statuses

Accommodation types:

- `ACTIVE`
- `INACTIVE`

Physical units:

- `ACTIVE`
- `INACTIVE`
- `MAINTENANCE`

`MAINTENANCE` means temporarily unavailable for reservation assignment.
`INACTIVE` means the resort does not currently offer the unit.

## Initial data relationships

```text
AccommodationType
  ├── AccommodationUnit
  └── AccommodationTypeAmenity ── Amenity
```

This milestone should not introduce a generic inventory engine or polymorphic
resource tables. Accommodation inventory has clear current requirements and can
remain its own focused module.

## Important rules

- A unit belongs to one accommodation type.
- Unit codes are unique.
- Capacity values must be positive and internally consistent.
- Units are deactivated rather than deleted when operational history may depend
  on them.
- A type cannot be made publicly available without at least one usable unit.
- Future reservation availability must exclude inactive and maintenance units.

## Deferred to later milestones

- Package composition and package prices
- Reservation availability
- Physical unit assignment
- Cleaning and maintenance work orders
- Images and external media storage
- Seasonal pricing
- Per-unit price overrides

## Open decisions

- Exact accommodation categories currently operated by the resort
- Whether adult and child limits are separate or only total capacity is needed
- Whether amenities belong to the type, the individual unit, or both
- Whether cottages and day-tour spaces follow the same capacity rules as rooms
- Whether public accommodation pages require images in the first version

## Decision log

### 2026-08-19

- Reservations will be package-based rather than direct physical-unit booking.
- Packages will reference accommodation types.
- Specific physical units will be assignable to reservations later.
- Renumbered from Milestone 6 after Role and Permission Administration was
  prioritized.
