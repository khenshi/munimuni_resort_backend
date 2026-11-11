# Rental Equipment — Initial Inventory Provisioning

**Updated:** 2026-11-08 (Asia/Manila)

This note extends the rental-equipment catalog contract with create-time
inventory provisioning. The existing routes, permissions, pricing rules, and
activation rules remain unchanged.

## Create a type with initial inventory

`POST /api/v1/equipment-types` still creates the type as `INACTIVE`. Add one of
these optional fields according to the tracking mode:

```json
{
  "name": "Life Vest",
  "trackingMode": "QUANTITY",
  "rentalPrice": "50.00",
  "pricingMode": "PER_USE",
  "initialStock": {
    "totalQuantity": 20,
    "unavailableQuantity": 2
  }
}
```

`initialStock` initializes the same absolute counts accepted by
`PATCH /equipment-types/:id/stock`. `unavailableQuantity` defaults to `0` and
cannot exceed `totalQuantity`.

## Generate individual assets

For `INDIVIDUAL` types, use `assetGeneration` instead of `initialStock`:

```json
{
  "name": "Single Kayak",
  "trackingMode": "INDIVIDUAL",
  "rentalPrice": "350.00",
  "pricingMode": "PER_HOUR",
  "assetGeneration": {
    "count": 3,
    "codePrefix": "KAYAK"
  }
}
```

This creates available, `GOOD` assets with codes `KAYAK-01` through
`KAYAK-03`. The prefix is normalized to uppercase and generated codes are
limited to 50 characters. The create response includes `generatedAssets` with
each generated asset's `id`, `code`, `condition`, and `status`.

Individual asset conditions are `GOOD` or `DAMAGED`. Individual rental returns
submit one of those conditions for every assigned asset; a `DAMAGED` return
moves the asset to maintenance. Quantity-tracked returns submit only
`damagedQuantity`.

`initialStock` on an `INDIVIDUAL` type and `assetGeneration` on a `QUANTITY`
type return `400`. Both options are optional, so existing create requests
remain valid. A generated asset-code collision returns `409` and rolls back
the type and all generated assets atomically.

## Rental payment fields

Initial issuance, balance payment, and timed extension requests use the shared
payment rules documented in [Payment methods and accounts](./payment-methods.md).
Cash omits the account and reference. Bank transfers and e-wallets require an
active matching `paymentAccountId` plus an external reference. Card and other
methods require a reference but do not use a configured account.
