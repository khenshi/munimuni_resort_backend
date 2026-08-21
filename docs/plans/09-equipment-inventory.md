# Milestone 9 Plan: Equipment Inventory

## Status

Part 1 in progress — persistence foundation.

## Goal

Profile and track resort equipment such as kayaks, boats, grills, life vests,
paddles, tables, and chairs without mixing physical inventory with accommodation
amenities.

## Core model

```text
EquipmentCategory
  └── EquipmentType
       └── EquipmentAsset (individual tracking only)
```

- A category groups related profiles, such as Water Sports or Cooking.
- An equipment type contains the shared profile, rental policy, usage capacity,
  lifecycle status, and tracking strategy.
- An equipment asset represents one identifiable physical item when individual
  tracking is required.

## Tracking strategies

### Individual

Use for boats, kayaks, and grills. Each asset has a unique code, condition,
operational status, and notes.

### Quantity

Use for life vests, paddles, tables, and chairs. The type stores total and
unavailable quantities. Operational availability is:

```text
totalQuantity - unavailableQuantity
```

This is current inventory availability, not date-based rental availability.

## Rental profile

An equipment type may be separately rentable. Rentable profiles require an exact
decimal price and one pricing mode:

- `PER_USE`
- `PER_HOUR`
- `PER_DAY`

Non-rentable equipment has no rental price or pricing mode. Package inclusion,
complimentary lending, checkout, and return workflows are deferred.

## Lifecycle

- Equipment types: `ACTIVE`, `INACTIVE`
- Individual assets: `AVAILABLE`, `MAINTENANCE`, `RETIRED`
- Asset conditions: `NEW`, `GOOD`, `FAIR`, `POOR`, `DAMAGED`

## Planned parts

1. Persistence models, migration, permissions, and audit constants
2. Category and equipment-type profiling routes
3. Individual asset and quantity-stock routes
4. Documentation, deployment, and final verification

## Deferred

- Reservation or guest assignment
- Date-based rental availability
- Checkout and return
- Damage charges and deposits
- Maintenance history and work orders
- Suppliers, purchasing, and depreciation
