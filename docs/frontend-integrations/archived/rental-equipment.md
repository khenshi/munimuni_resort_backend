# Rental Equipment — Admin Integration

**Updated:** 2026-10-17 (Asia/Manila)
**Status:** Finished — admin frontend implemented

The equipment catalog contains rental equipment exclusively. Every type has a
positive rental rate, including inactive types. Remove the editable rentable
toggle from Admin forms; use the existing ACTIVE/INACTIVE status action. The
catalog has no categories: manage types directly and their physical assets.

## Routes and permissions

Type/asset paths and shared permission identifiers are retained:

| Resource                     | Operations                  | Permissions                                                           |
| ---------------------------- | --------------------------- | --------------------------------------------------------------------- |
| `/equipment-types`           | GET, POST; GET/PATCH `/:id` | `equipment:read`, `equipment:create`, `equipment:update` respectively |
| `/equipment-types/:id/stock` | PATCH                       | `equipment:update`                                                    |
| `/equipment-assets`          | GET, POST; GET/PATCH `/:id` | `equipment:read`, `equipment:create`, `equipment:update` respectively |

All routes use the `/api/v1` prefix and require staff authentication. Image and
rental transaction routes retain their existing contracts and permissions.
The `/equipment-categories` resource is removed. Delete its management UI and
API calls. Shared equipment permissions remain required for types and assets.

## Type creation

```json
{
  "name": "Single Kayak",
  "trackingMode": "INDIVIDUAL",
  "capacity": 1,
  "rentalPrice": "350.00",
  "pricingMode": "PER_HOUR"
}
```

`name`, `trackingMode`, `rentalPrice`, and `pricingMode` are
required. Description and capacity retain their existing optional behavior.
Creation starts INACTIVE, and stock/assets are managed using the existing
endpoints before activation.

`rentalPrice` must be a positive decimal string with at most two decimal places.
Supported modes remain `PER_USE`, `PER_HOUR`, `PER_DAY`, and `PER_INTERVAL`.
Interval pricing requires integer `rentalIntervalMinutes` from 1 to 1440.
Other pricing modes store null interval minutes; an hourly rental reports an
effective interval of 60 minutes in its rate snapshot.

## Updates and responses

- Stop sending `isRentable` on create/PATCH. Supplying it returns HTTP 400;
  there is no compatibility alias.
- Remove `categoryId` from create, PATCH, and list query inputs. Supplying it
  returns HTTP 400. Remove category selectors and filters; type responses no
  longer include `category`.
- PATCH may omit `rentalPrice` or `pricingMode` to keep the existing value.
  Explicit null is invalid for either field.
- Changing to `PER_INTERVAL` must produce a valid merged interval. Changing
  away clears stored interval minutes. Contradictory supplied minutes fail
  validation.
- Type responses retain their existing shape except that `isRentable` is
  removed together with `category`, `rentalPrice` is always a decimal string,
  and `pricingMode` is always one of the four modes. Existing images, stock, tracking,
  capacity, timestamps, and status fields remain.
- Deactivating a type retains its rate. It returns HTTP 409 when issued rental
  equipment must first be returned. Activation requires available stock.

The rental-availability response still exposes a calculated `rentable` boolean.
It indicates that type status permits renting; it is not stored or
editable. Also check `withinOperatingHours` and `availableQuantity` before
presenting issuance as available. Inactive types report
`rentable: false`, zero available quantity, and a null rate.

## Errors and preserved rental rules

HTTP 400 covers missing/null/nonpositive rates, invalid pricing mode or interval,
the removed toggle/category input, and invalid activation/stock state. HTTP 401/403 retain the
existing authentication/permission rules; missing resources return HTTP 404.
HTTP 409 covers uniqueness, outstanding-rental deactivation, unavailable
inventory, stale expected rates, and existing rental/payment conflicts.

Issuance remains restricted to checked-in reservations during rental operating
hours, with exact upfront payment and idempotency. Returns, timed extensions,
historical rate snapshots, rental settlement, and stay-checkout gates retain
their existing behavior. Rename catalog labels to Rental Equipment, Types, and
Assets while keeping Rentals for issued transactions.

## Rollout checklist

1. Deploy the schema migrations and backend together. Required rental rates
   are enforced by the database. The category-removal migration drops the
   category table and type relation;
   it does not provide old-field compatibility. Disposable development rollout
   may use the guarded reset/reseed. Prior development data and sessions are
   replaced by that reset.
2. Update Admin request builders, response parsers, forms, and fixtures to remove
   `isRentable`, `categoryId`, category responses, and category routes, and require
   rates. Coordinate these breaking field changes with backend deployment.
3. Verify type creation, both tracking modes, activation/deactivation, rental
   availability, paid issuance, and timed extension against the new contract.

The separate Admin repository implementation is outside this backend change.
