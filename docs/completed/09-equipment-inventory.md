# Milestone 9: Equipment Inventory

## Goal

Profile and track resort equipment such as kayaks, boats, grills, life vests,
paddles, tables, and chairs without treating physical inventory as amenities.

## Inventory model

```text
EquipmentCategory
  └── EquipmentType
       └── EquipmentAsset (individual tracking only)
```

- Categories organize related equipment profiles.
- Types hold shared descriptions, capacity, rental pricing, lifecycle, and the
  tracking strategy.
- Assets represent uniquely identifiable physical items.

## Tracking strategies

`INDIVIDUAL` is intended for items such as kayaks, boats, and grills. Each item
has a unique uppercase code, condition, operational status, and optional notes.

`QUANTITY` is intended for interchangeable items such as life vests and chairs.
The type stores total and unavailable counts. The API calculates availability:

```text
available = total - unavailable
```

Stock updates set absolute counts. This makes repeated frontend requests
idempotent and avoids accidentally applying an increment twice.

## Rental profile

Rentable types require a positive decimal-string price and one pricing mode:
`PER_USE`, `PER_HOUR`, or `PER_DAY`. Non-rentable types have no rental price or
pricing mode.

## Lifecycle and integrity rules

- Types are created `INACTIVE` with zero inventory.
- An equipment type needs available inventory before activation.
- An active type must retain at least one available item.
- Categories with active types cannot be deactivated.
- Tracking mode is immutable after type creation.
- Assets can only belong to `INDIVIDUAL` types.
- Aggregate stock can only be set on `QUANTITY` types.
- Unavailable quantity cannot exceed total quantity.
- A `DAMAGED` asset cannot be `AVAILABLE`.

Equipment types use `ACTIVE` and `INACTIVE`. Asset conditions are `NEW`, `GOOD`,
`FAIR`, `POOR`, and `DAMAGED`. Asset statuses are `AVAILABLE`, `MAINTENANCE`, and
`RETIRED`.

## Staff routes

| Method | Route                                      | Permission         |
| ------ | ------------------------------------------ | ------------------ |
| POST   | `/api/v1/equipment-categories`             | `equipment:create` |
| GET    | `/api/v1/equipment-categories`             | `equipment:read`   |
| GET    | `/api/v1/equipment-categories/:id`         | `equipment:read`   |
| PATCH  | `/api/v1/equipment-categories/:id`         | `equipment:update` |
| POST   | `/api/v1/equipment-types`                  | `equipment:create` |
| GET    | `/api/v1/equipment-types`                  | `equipment:read`   |
| GET    | `/api/v1/equipment-types/:id`              | `equipment:read`   |
| PATCH  | `/api/v1/equipment-types/:id`              | `equipment:update` |
| PATCH  | `/api/v1/equipment-types/:id/stock`        | `equipment:update` |
| POST   | `/api/v1/equipment-assets`                 | `equipment:create` |
| GET    | `/api/v1/equipment-assets`                 | `equipment:read`   |
| GET    | `/api/v1/equipment-assets/:id`             | `equipment:read`   |
| PATCH  | `/api/v1/equipment-assets/:id`             | `equipment:update` |

List routes support pagination and relevant search/status/type filters.

## Default permissions

- `SUPERADMIN`: all equipment permissions
- `ADMIN`: read, create, and update
- `MANAGER`: read, create, and update
- `FRONT_DESK`: read

Customized role assignments are preserved by the seed.

## Audit events

- `EQUIPMENT_CATEGORY_CREATED`
- `EQUIPMENT_CATEGORY_UPDATED`
- `EQUIPMENT_TYPE_CREATED`
- `EQUIPMENT_TYPE_UPDATED`
- `EQUIPMENT_ASSET_CREATED`
- `EQUIPMENT_ASSET_UPDATED`
- `EQUIPMENT_STOCK_UPDATED`

## Deferred

- Reservation or guest assignment
- Date-based rental availability
- Checkout and return
- Damage charges, deposits, and maintenance history
- Suppliers, purchasing, and depreciation

## Verification

The milestone is covered by unit, route, permission, validation, audit, and
Swagger-contract tests. The full unit and end-to-end suites, lint, formatting,
type checking, and production build pass.
