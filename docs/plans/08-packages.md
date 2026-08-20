# Milestone 8 Plan: Packages

## Status

Part 1 in progress — persistence foundation.

## Goal

Allow the resort to define customer-facing packages composed of one or more
accommodation requirements and clearly described inclusions.

## Core concept

A package describes what can be reserved. It references accommodation types and
required quantities, not physical unit numbers.

Example:

```text
Family Overnight Package
  ├── 2 × Deluxe Room
  ├── 1 × Family Cottage
  ├── Up to 12 guests
  └── Package inclusions
```

## Proposed scope

- Create, list, view, and update packages
- Package name, slug, short description, and full description
- Draft, active, and inactive lifecycle
- Base price stored as an exact decimal amount
- Included and maximum guest counts
- Package-to-accommodation-type requirements with quantities
- Ordered textual inclusions
- Public listing and details for active packages
- Staff pagination, search, and status filters
- Permissions for package administration
- Audit events for package changes
- Prisma migration, Zod DTOs, Swagger, unit tests, and end-to-end tests

## Proposed data relationships

```text
Package
  ├── PackageAccommodationRequirement ── AccommodationType
  └── PackageInclusion
```

A dedicated accommodation-requirement table is clearer than storing the package
composition in JSON. It supports validation and future availability queries.

## Important rules

- An active package must contain at least one bookable requirement or an
  explicitly approved non-accommodation offering.
- Required quantities must be positive whole numbers.
- Package requirements reference accommodation types, never specific units.
- The same accommodation type appears at most once in a package.
- Active packages cannot reference inactive accommodation types.
- Prices use database decimal values, never floating-point numbers.
- Old reservations must not change when a package is edited later; Milestone 8
  will create reservation snapshots.

## Scope discipline

This milestone should not introduce a universal product, shopping-cart, coupon,
or dynamic pricing engine. Those abstractions are unnecessary until real resort
requirements demand them.

## Deferred to later milestones

- Reservation creation
- Availability calculation
- Unit assignment
- Add-ons and equipment rentals
- Seasonal and date-specific pricing
- Discounts and promotions
- Deposits and payments
- Package images and media storage

## Open decisions

- Whether packages can be day-tour, overnight, or both
- Whether customers can change quantities or package composition
- Whether guest limits distinguish adults and children
- Whether extra guests have a fixed surcharge
- Whether inclusions need quantities and units or plain ordered text initially
- Whether any package can contain no accommodation requirement

## Approved decisions

- Packages support `DAY_TOUR` and `OVERNIGHT`.
- The basic day-tour package has no accommodation requirement and uses
  per-person pricing. Its inclusion list may be empty.
- Overnight packages use fixed pricing, require accommodation requirements, and
  include entrance for the package's specified `includedGuests`.
- Customers cannot customize package quantities or composition yet.
- Guest limits do not distinguish adults and children yet.
- Extra-guest pricing is deferred until the resort defines its rate policy.
- Inclusions are optional ordered text entries.

## Decision log

### 2026-08-19

- Customers reserve packages rather than directly reserving physical units.
- One package may contain different accommodation types and quantities.
- Physical unit selection is not part of package configuration.
- Renumbered from Milestone 7 after Role and Permission Administration was
  prioritized.
