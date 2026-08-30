# Admin Frontend Integration Changes

This document contains only the newest admin integration work. Continue using
the frontend's already implemented contracts for older modules. Use
[`ROUTE_INTEGRATION_STATUS.md`](./ROUTE_INTEGRATION_STATUS.md) to record when
each route below becomes connected.

All API paths are relative to `/api/v1`. Admin routes require the staff access
token; `/public/*` availability routes remain unauthenticated.

## Day-tour packages with accommodations

Day-tour packages may now include day-use accommodation such as cottages.
Both `PER_PERSON` Basic Day Tour and `FIXED` bundled day tours accept an optional
`requirements` array. A package without accommodation continues to send an
empty array.

```json
{
  "name": "Family Cottage Day Tour",
  "slug": "family-cottage-day-tour",
  "type": "DAY_TOUR",
  "pricingMode": "FIXED",
  "basePrice": "3500.00",
  "includedGuests": 10,
  "status": "DRAFT",
  "requirements": [
    {
      "accommodationTypeId": "ce56cc18-9272-490c-900a-c459db55fef5",
      "quantity": 1
    }
  ],
  "inclusions": ["Use of one cottage", "Swimming pool access"]
}
```

Frontend rules:

- Load choices from `GET /accommodation-types`.
- Use a repeatable accommodation selector with type and quantity.
- Do not allow the same accommodation type twice.
- Keep `maxGuests` empty for every day tour; all day-tour guests use the shared
  daily capacity.
- For a fixed day tour, `includedGuests` remains the package's “good for” count.
- When `requirements` is included in `PATCH /packages/:id`, send the complete
  desired list. An empty list removes every requirement. Omitting it leaves the
  list unchanged.
- Show only active types when activating a package. The backend also requires
  enough active physical units for every quantity.

Availability for a cottage day tour checks two independent resources:

```text
shared day-tour guest capacity
+ required accommodation-unit availability
```

`GET /public/packages/:slug/availability` can therefore return both
`dayTourCapacity` and `accommodationCapacity`. Handle
`DAY_TOUR_CAPACITY_EXCEEDED` and `ACCOMMODATION_UNAVAILABLE`. Required physical
units can be selected by staff while pending and are automatically assigned
when the required deposit confirms the reservation.

Relevant package routes:

| Method  | Route           | Permission        |
| ------- | --------------- | ----------------- |
| `POST`  | `/packages`     | `packages:create` |
| `PATCH` | `/packages/:id` | `packages:update` |

## Images during package or accommodation-type creation

Images appear in the same frontend form or wizard, but the frontend must submit
details and files through separate API calls.

```text
1. Submit JSON details
2. Receive the created record ID
3. Upload selected images one at a time using that ID
4. Set cover, alt text, and order
5. Keep the record DRAFT/INACTIVE until the workflow is complete
```

Package flow:

```http
POST /packages
POST /packages/:id/images
PUT /packages/:id/images/order
PATCH /packages/:id/images/:imageId
```

Accommodation-type flow:

```http
POST /accommodation-types
POST /accommodation-types/:id/images
PUT /accommodation-types/:id/images/order
PATCH /accommodation-types/:id/images/:imageId
```

Implementation requirements:

- Store selected browser files locally until the JSON create request succeeds.
- Upload exactly one image per request as `multipart/form-data` using `file`.
  Optional fields are `altText` (maximum 200 characters) and `isCover`.
- Accept JPEG, PNG, or WebP files up to 5 MB in the browser, while still
  treating backend validation as authoritative.
- Show progress and failure separately for each file.
- If one upload fails, keep the created package/type and retry only that file.
- Do not repeat the JSON create request after an upload failure.
- Reload `GET /packages/:id` or `GET /accommodation-types/:id` after uploads,
  ordering, cover changes, or deletion.
- Do not construct provider URLs or save Cloudinary identifiers in frontend
  state. Use the backend image response.

## Resort settings

Admin and Superadmin receive `settings:read` and `settings:update` by default.

| Method  | Route       | Permission        |
| ------- | ----------- | ----------------- |
| `GET`   | `/settings` | `settings:read`   |
| `PATCH` | `/settings` | `settings:update` |

```ts
interface ResortSettings {
  dayTourDailyCapacity: number; // 1–10,000
  reservationDepositPercentage: number; // 1–100
  reservationPaymentWindowHours: number; // 1–720
  updatedAt: string;
}
```

Example partial update:

```json
{
  "dayTourDailyCapacity": 150
}
```

Capacity changes affect availability checks immediately. Deposit percentage and
payment-window changes affect only reservations created afterward because each
reservation stores policy snapshots. Never recalculate booking totals or
deadlines in the frontend; reload backend responses after mutations.

The settings form must load current values, show permission-allowed actions,
submit only changed fields, map validation `errors[].path` to inputs, and replace
local state with the successful backend response.

## Overnight pricing and capacity

- Treat an overnight package's `basePrice` as its price per night.
- Restrict overnight `maxGuests` to 1–100 in the form; the backend enforces the
  same limit.
- Reservation responses expose `stay.numberOfNights`; their snapshotted
  `pricing.packageSubtotal` already contains nightly rate × nights.
- Do not multiply totals again in the admin frontend.
- `POST /public/reservations/quote` is available for customer-side estimates.
  It is public, non-binding, and does not create a hold.

## Connection checklist

- Package form allows optional day-use accommodation requirements.
- Availability UI can show simultaneous guest-capacity and unit conflicts.
- Staff assignment UI no longer assumes every day tour has zero units.
- Create forms use JSON creation followed by image uploads.
- Image failures are retryable without creating duplicate records.
- Settings screen uses backend values as authoritative.
- Overnight forms label `basePrice` as “price per night” and cap guests at 100.
- Update `ROUTE_INTEGRATION_STATUS.md` only after production frontend code calls
  each route and exposes a working user flow.
