# API Route Reference

All routes are relative to `/api/v1`. Swagger at `/api/v1/docs` is the exact
request and response schema reference when `SWAGGER_ENABLED=true`.

## Media response contract

Resource reads return an ordered `images` array using this public shape:

```json
{
  "id": "37d80af8-0542-45c8-a8c3-ea4bcba47725",
  "url": "https://res.cloudinary.com/munimuni/image/upload/package-family.jpg",
  "width": 1600,
  "height": 1200,
  "format": "jpg",
  "altText": "Family enjoying the resort swimming pool",
  "position": 0,
  "isCover": true
}
```

An empty gallery is `[]`, not `null`. Responses never contain provider asset
IDs, Cloudinary public IDs, credentials, or internal folder names.

These existing reads include images:

| Access | Method | Route                         | Image source                           |
| ------ | ------ | ----------------------------- | -------------------------------------- |
| Public | `GET`  | `/public/accommodation-types` | Accommodation-type gallery             |
| Public | `GET`  | `/public/packages`            | Package and requirement type galleries |
| Public | `GET`  | `/public/packages/:slug`      | Package and requirement type galleries |
| Staff  | `GET`  | `/accommodation-types`        | Accommodation-type gallery             |
| Staff  | `GET`  | `/accommodation-types/:id`    | Accommodation-type gallery             |
| Staff  | `GET`  | `/accommodation-units`        | Inherited accommodation-type gallery   |
| Staff  | `GET`  | `/accommodation-units/:id`    | Inherited accommodation-type gallery   |
| Staff  | `GET`  | `/packages`                   | Package and requirement type galleries |
| Staff  | `GET`  | `/packages/:id`               | Package and requirement type galleries |
| Staff  | `GET`  | `/equipment-types`            | Equipment-type gallery                 |
| Staff  | `GET`  | `/equipment-types/:id`        | Equipment-type gallery                 |
| Staff  | `GET`  | `/equipment-assets`           | Inherited equipment-type gallery       |
| Staff  | `GET`  | `/equipment-assets/:id`       | Inherited equipment-type gallery       |

Package requirement objects expose their ordered images at
`requirement.accommodationType.images`. Accommodation units and equipment assets
expose their type-owned gallery as the resource's `images`; no image rows are
copied to the individual unit or asset.

## Staff image routes

All staff image routes require a bearer access token and the permission shown.
The existing global rate limit also applies.

### Package images

| Method   | Route                           | Permission        | Success               |
| -------- | ------------------------------- | ----------------- | --------------------- |
| `POST`   | `/packages/:id/images`          | `packages:update` | `201` image           |
| `PUT`    | `/packages/:id/images/order`    | `packages:update` | `200` ordered gallery |
| `PATCH`  | `/packages/:id/images/:imageId` | `packages:update` | `200` image           |
| `DELETE` | `/packages/:id/images/:imageId` | `packages:update` | `204` empty body      |

Maximum gallery size: 10 images.

### Accommodation-type images

| Method   | Route                                      | Permission              | Success               |
| -------- | ------------------------------------------ | ----------------------- | --------------------- |
| `POST`   | `/accommodation-types/:id/images`          | `accommodations:update` | `201` image           |
| `PUT`    | `/accommodation-types/:id/images/order`    | `accommodations:update` | `200` ordered gallery |
| `PATCH`  | `/accommodation-types/:id/images/:imageId` | `accommodations:update` | `200` image           |
| `DELETE` | `/accommodation-types/:id/images/:imageId` | `accommodations:update` | `204` empty body      |

Maximum gallery size: 10 images.

### Equipment-type images

| Method   | Route                                  | Permission         | Success               |
| -------- | -------------------------------------- | ------------------ | --------------------- |
| `POST`   | `/equipment-types/:id/images`          | `equipment:update` | `201` image           |
| `PUT`    | `/equipment-types/:id/images/order`    | `equipment:update` | `200` ordered gallery |
| `PATCH`  | `/equipment-types/:id/images/:imageId` | `equipment:update` | `200` image           |
| `DELETE` | `/equipment-types/:id/images/:imageId` | `equipment:update` | `204` empty body      |

Maximum gallery size: 5 images.

## Image requests

Upload one image per `multipart/form-data` request:

| Field     | Required | Rules                                             |
| --------- | -------- | ------------------------------------------------- |
| `file`    | Yes      | Decoded JPEG, PNG, or WebP; maximum 5 MB          |
| `altText` | No       | String up to 200 characters; blank becomes `null` |
| `isCover` | No       | Boolean; first image defaults to cover            |

The server validates the file content and generates its storage key. Clients
cannot provide a provider public ID or target folder.

Reorder requests replace the entire order:

```json
{
  "imageIds": [
    "37d80af8-0542-45c8-a8c3-ea4bcba47725",
    "6779035d-8964-4920-8577-89c78495963c"
  ]
}
```

Every current image ID must appear exactly once. Patch requests require at least
one supported field:

```json
{
  "altText": "Family enjoying the resort swimming pool",
  "isCover": true
}
```

Selecting a cover unsets the previous cover transactionally. Setting
`isCover: false` is allowed. Deleting the cover promotes the first remaining
image, and deletion compacts positions back to `0..n-1`.

## Image errors

All errors use the standard API error body documented by Swagger.

| Status | Meaning                                                                                              |
| ------ | ---------------------------------------------------------------------------------------------------- |
| `400`  | Missing, empty, malformed, unsupported, or oversized file; invalid body/order; gallery limit reached |
| `401`  | Missing or invalid access token                                                                      |
| `403`  | Required update permission is missing                                                                |
| `404`  | Owner or owned image does not exist                                                                  |
| `409`  | Concurrent order or cover conflict could not be retried                                              |
| `429`  | Global request limit exceeded                                                                        |
| `502`  | Media provider upload or deletion failed                                                             |

Provider response bodies and credentials are never returned to clients.

## Public reservation quote

| Access | Method | Route                        | Purpose                         |
| ------ | ------ | ---------------------------- | ------------------------------- |
| Public | `POST` | `/public/reservations/quote` | Availability and pricing preview |

The quote is non-binding. Overnight pricing returns a per-night base rate and
a package subtotal multiplied by `stay.numberOfNights`. Creating the
reservation reruns the same rules transactionally.

## Guest profiles and reservation occupants

Public guest-list routes require a matching booking reference and normalized
reservation contact email. They do not require a customer account or JWT and
are limited to 10 requests per minute per client.

| Access | Method  | Route                                   | Permission      |
| ------ | ------- | --------------------------------------- | --------------- |
| Public | `POST`  | `/public/reservations/occupants/lookup` | Reference/email |
| Public | `PUT`   | `/public/reservations/occupants`        | Reference/email |
| Staff  | `GET`   | `/guests`                               | `guests:read`   |
| Staff  | `GET`   | `/guests/:id`                           | `guests:read`   |
| Staff  | `PATCH` | `/guests/:id`                           | `guests:update` |
| Staff  | `GET`   | `/reservations/:id/occupants`           | `guests:read`   |
| Staff  | `PUT`   | `/reservations/:id/occupants`           | `guests:update` |

Both replacement routes accept the complete desired `occupants` array. An
empty array clears the list. The list may be partial but cannot exceed the
reservation's `guestCount`. Rejected and cancelled reservations cannot be
changed.

Reservation creation, public lookup, and staff reservation list/detail
responses contain only `occupantRegistration` counts. Names, birth dates,
emails, and phone numbers are returned only by the dedicated occupant routes.

## Staff reservation creation

| Method | Route           | Permission            | Success                      |
| ------ | --------------- | --------------------- | ---------------------------- |
| `POST` | `/reservations` | `reservations:create` | `201` full staff reservation |

The request body matches public reservation creation, but requires a staff JWT.
It reuses the same availability, pricing, deposit, deadline, and contact guest
profile workflow, while attributing the creation audit event to the staff user.

## Resort operational settings

| Method  | Route       | Permission        | Success                |
| ------- | ----------- | ----------------- | ---------------------- |
| `GET`   | `/settings` | `settings:read`   | `200` current settings |
| `PATCH` | `/settings` | `settings:update` | `200` updated settings |

The singleton settings resource controls shared day-tour capacity and the
deposit/deadline snapshots used for newly created reservations.

## Payments and reservation balances

| Method | Route                              | Permission        | Success                  |
| ------ | ---------------------------------- | ----------------- | ------------------------ |
| `GET`  | `/reservations/:id/payments`       | `payments:read`   | `200` summary and ledger |
| `POST` | `/reservations/:id/payments`       | `payments:create` | `201` payment and summary|
| `POST` | `/payments/:id/refunds`            | `payments:refund` | `201` refund and summary |
| `POST` | `/payments/:id/void`               | `payments:void`   | `200` payment and summary|
| `POST` | `/payment-refunds/:id/void`        | `payments:void`   | `200` payment and summary|

Financial entries are immutable. There are no generic payment update or delete
routes; corrections use explicit void and refund actions. Payment/refund
creation accepts an optional UUID `idempotencyKey` for safe exact retries.

Public reservation creation/lookup and staff reservation list/detail expose
only `paymentSummary`: paid, refunded, net paid, balance due, and state. Full
ledger data—including methods, external references, notes, reasons, and staff
identities—is available only from the permission-protected payment-history
route.

## Deposits and private payment proofs

Public routes require booking reference plus contact email instead of a JWT:

| Access | Method | Route                                             | Success |
| ------ | ------ | ------------------------------------------------- | ------- |
| Public | `POST` | `/public/reservations/payment-submissions`        | `201`   |
| Public | `POST` | `/public/reservations/payment-submissions/lookup` | `200`   |

The submission route accepts one private JPEG, PNG, or WebP file up to 5 MB as
`multipart/form-data`. It stores an unverified claim, never a verified ledger
payment. Proof access uses short-lived signed URLs.

Staff review routes require `payments:review`:

| Method | Route                              | Success |
| ------ | ---------------------------------- | ------- |
| `GET`  | `/payment-submissions`             | `200`   |
| `GET`  | `/payment-submissions/:id`         | `200`   |
| `POST` | `/payment-submissions/:id/approve` | `201`   |
| `POST` | `/payment-submissions/:id/reject`  | `201`   |
| `POST` | `/reservations/:id/payment-deadline` | `200` |

Approval atomically creates one verified payment. Verified deposits trigger
automatic confirmation and deterministic overnight unit assignment. If no
matching unit is available, the payment remains verified while the reservation
stays pending for staff action.
