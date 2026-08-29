# Resort/Admin Frontend Integration Guide

This guide is the integration contract for the resort/admin frontend.
Authentication, refresh-token handling, staff administration, role permissions,
and audit logs are established behavior. For the separate customer application,
use [Customer Booking Site Integration](./customer-booking-site-integration.md).

For the admin application's actual connection state, use
[`ROUTE_INTEGRATION_STATUS.md`](./ROUTE_INTEGRATION_STATUS.md). This guide
documents every backend capability available to that frontend; a documented
route is not necessarily connected until it appears in that file's connected
section.

## Current integration target

The currently supported operational domains are:

- Public accommodation and package browsing for customers
- Accommodation types, physical units, and amenities for authorized staff
- Package creation and management for authorized staff
- Equipment categories, equipment types, individual assets, and quantity stock
  for authorized staff
- Image galleries for packages, accommodation types, and equipment types

Reservation availability, creation, expiration, guest registration, deposits,
private payment proofs, staff proof review, automatic unit assignment, manual
payment management, and automatic confirmation are available.

All paths below are relative to the configured base URL, which normally ends in
`/api/v1`. Swagger remains the exact schema reference at `/api/v1/docs` when
`SWAGGER_ENABLED=true`.

## Existing client behavior to retain

- Keep access tokens in application memory.
- Send the access token as `Authorization: Bearer <token>` on staff routes.
- Send `credentials: 'include'` for login, refresh, and logout.
- Allow only one refresh request at a time.
- Use `user.permissions` for interface visibility while allowing the backend to
  make the final authorization decision.
- Map backend validation `errors[].path` values to form fields.

## Permission-driven navigation and actions

| Permission              | Frontend capability                         |
| ----------------------- | ------------------------------------------- |
| `users:read`            | View staff accounts                         |
| `users:create`          | Create staff accounts                       |
| `users:update`          | Edit staff identity and role                |
| `users:suspend`         | Suspend or reactivate staff                 |
| `users:reset-password`  | Assign a temporary staff password           |
| `roles:read`            | View roles and assigned permissions         |
| `roles:update`          | Replace a role's permission set             |
| `permissions:read`      | Load the assignable permission catalog      |
| `audit:read`            | View administrative and security history    |
| `accommodations:read`   | View types, units, and amenities            |
| `accommodations:create` | Create types, units, and amenities          |
| `accommodations:update` | Edit inventory and accommodation galleries  |
| `packages:read`         | View staff package records                  |
| `packages:create`       | Create packages                             |
| `packages:update`       | Edit packages and package image galleries   |
| `equipment:read`        | View equipment profiles and inventory       |
| `equipment:create`      | Create categories, types, and assets        |
| `equipment:update`      | Edit inventory and equipment-type galleries |
| `reservations:read`     | View reservation lists and details          |
| `reservations:create`   | Create reservations for customers           |
| `reservations:update`   | Change statuses and staff-only notes        |
| `reservations:assign`   | Assign physical units to overnight bookings |
| `guests:read`           | View guest profiles and occupant lists      |
| `guests:update`         | Edit profiles and reservation occupants     |
| `payments:read`         | View balances and transaction history       |
| `payments:create`       | Record externally collected payments        |
| `payments:refund`       | Record money returned to a customer         |
| `payments:void`         | Void an incorrect payment or refund         |
| `payments:review`       | Review private customer payment proofs      |

Do not hardcode permissions by role. Superadmins can change role-permission
assignments through the backend.

## Shared image contract

Package, accommodation-type, equipment-type, and inherited asset responses use
the same provider-neutral image shape:

```ts
interface MediaImage {
  id: string;
  url: string;
  width: number;
  height: number;
  format: string;
  altText: string | null;
  position: number;
  isCover: boolean;
}
```

Treat `images` as an ordered array and expect `[]`, never `null`, when a gallery
is empty. Do not expect Cloudinary `publicId`, provider asset IDs, credentials,
or internal folder names in API responses.

For display selection:

1. Use the resource image with `isCover: true` when present.
2. Otherwise use the first item in its ordered `images` array.
3. For a package with no package image, use the first cover image from its
   ordered accommodation requirements.
4. Otherwise render a frontend-owned local placeholder.

Accommodation units and equipment assets inherit their type gallery through
their respective responses. Package requirements expose
`accommodationType.images`; the backend does not duplicate inherited image
records.

Use the HTTPS `url` returned by the API. The frontend cannot and should not
construct Cloudinary URLs because provider identifiers are deliberately hidden.
Use `width` and `height` to reserve layout space, CSS `object-fit` for display
cropping, responsive image dimensions, and lazy loading for non-cover images.

## Customer workflow context

The admin frontend normally consumes the staff routes later in this guide, but
staff screens must understand the public workflow that created each booking.
The authoritative customer-site implementation contract is the dedicated
[customer guide](./customer-booking-site-integration.md).

### Public routes

| Method | Route                                             | Purpose                          |
| ------ | ------------------------------------------------- | -------------------------------- |
| GET    | `/public/accommodation-types`                     | Active accommodation catalog     |
| GET    | `/public/packages`                                | Paginated active package catalog |
| GET    | `/public/packages/:slug`                          | Active package details           |
| GET    | `/public/packages/:slug/availability`             | Date/guest availability          |
| POST   | `/public/reservations`                            | Create a pending reservation     |
| POST   | `/public/reservations/lookup`                     | Reference/email lookup           |
| POST   | `/public/reservations/occupants/lookup`           | Retrieve guest list              |
| PUT    | `/public/reservations/occupants`                  | Replace guest list               |
| POST   | `/public/reservations/payment-submissions`        | Upload proof                     |
| POST   | `/public/reservations/payment-submissions/lookup` | List proofs                      |

These routes require no access token. The public package list supports:

```text
?type=DAY_TOUR&page=1&limit=20
?type=OVERNIGHT&page=1&limit=20
```

The package-detail page should use the package `slug`, not its UUID.

### Public package shape

```ts
interface PublicPackage {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  description: string | null;
  type: 'DAY_TOUR' | 'OVERNIGHT';
  pricingMode: 'PER_PERSON' | 'FIXED';
  basePrice: string | null;
  weekdayPricePerGuest: string | null;
  weekendPricePerGuest: string | null;
  includedGuests: number | null;
  maxGuests: number | null;
  requirements: Array<{
    accommodationType: {
      id: string;
      name: string;
      maxGuests: number;
      images: MediaImage[];
    };
    quantity: number;
  }>;
  inclusions: string[];
  images: MediaImage[];
}
```

Display price according to `pricingMode`:

- `PER_PERSON`: show both weekday and weekend per-person prices.
- `FIXED`: show a label such as `₱12,500.00 per package`.

Treat all price fields as decimal strings. Do not use JavaScript floating-point
numbers for financial calculations. A display-only formatter may convert them
carefully or use a decimal/currency library.

For a Basic Day Tour, `basePrice`, `includedGuests`, and `maxGuests` are null.
For a fixed day-tour package, `includedGuests` is its "good for" count and
`maxGuests` is null. For an overnight package, `includedGuests` is null because
entrance is free for every guest; `maxGuests` is its accommodation capacity.

Public package responses intentionally exclude package status, timestamps, and
physical unit identifiers. They describe the offer but do not promise
availability for specific dates.

## Staff accommodation screens

### Routes

| Method | Route                                      | Purpose                      |
| ------ | ------------------------------------------ | ---------------------------- |
| POST   | `/amenities`                               | Create amenity               |
| GET    | `/amenities`                               | List amenities               |
| PATCH  | `/amenities/:id`                           | Update or deactivate amenity |
| POST   | `/accommodation-types`                     | Create accommodation type    |
| GET    | `/accommodation-types`                     | Search and filter types      |
| GET    | `/accommodation-types/:id`                 | Type details                 |
| PATCH  | `/accommodation-types/:id`                 | Update type and amenities    |
| POST   | `/accommodation-types/:id/images`          | Upload one type image        |
| PUT    | `/accommodation-types/:id/images/order`    | Replace gallery order        |
| PATCH  | `/accommodation-types/:id/images/:imageId` | Edit image metadata          |
| DELETE | `/accommodation-types/:id/images/:imageId` | Delete image                 |
| POST   | `/accommodation-units`                     | Create physical unit         |
| GET    | `/accommodation-units`                     | Search and filter units      |
| GET    | `/accommodation-units/:id`                 | Unit details                 |
| PATCH  | `/accommodation-units/:id`                 | Update unit or status        |

Recommended screen order:

1. Amenity list and form
2. Accommodation-type list and form
3. Physical-unit list and form

Create accommodation types as `INACTIVE`. Add at least one active physical unit
before activating the type. If a `400` response says an active package depends
on the type or units, direct staff to update/deactivate that package first.

Unit codes are normalized to uppercase by the backend. Unit statuses are
`ACTIVE`, `INACTIVE`, and `MAINTENANCE`.

## Staff package screens

### Routes

| Method | Route                           | Purpose                               |
| ------ | ------------------------------- | ------------------------------------- |
| POST   | `/packages`                     | Create package                        |
| GET    | `/packages`                     | Search, filter, and paginate packages |
| GET    | `/packages/:id`                 | Package details                       |
| PATCH  | `/packages/:id`                 | Update details and composition        |
| POST   | `/packages/:id/images`          | Upload one package image              |
| PUT    | `/packages/:id/images/order`    | Replace gallery order                 |
| PATCH  | `/packages/:id/images/:imageId` | Edit image metadata                   |
| DELETE | `/packages/:id/images/:imageId` | Delete image                          |

The staff list supports `search`, `type`, `status`, `page`, and `limit` query
parameters. Package statuses are `DRAFT`, `ACTIVE`, and `INACTIVE`.

### Basic day-tour request

```json
{
  "name": "Basic Day Tour",
  "slug": "basic-day-tour",
  "type": "DAY_TOUR",
  "pricingMode": "PER_PERSON",
  "weekdayPricePerGuest": "250.00",
  "weekendPricePerGuest": "300.00",
  "status": "DRAFT",
  "requirements": [],
  "inclusions": []
}
```

Do not send `basePrice`, `includedGuests`, or `maxGuests` for a Basic Day Tour.

### Bundled day-tour request

```json
{
  "name": "Family Day Tour Package",
  "slug": "family-day-tour-package",
  "type": "DAY_TOUR",
  "pricingMode": "FIXED",
  "basePrice": "2500.00",
  "includedGuests": 10,
  "status": "DRAFT",
  "requirements": [],
  "inclusions": ["Swimming pool access", "Use of one grill"]
}
```

`includedGuests` is the package's "good for" count. Do not send weekday or
weekend prices: reservation pricing will use the active Basic Day Tour price
for guests beyond that count.

### Overnight-package request

```json
{
  "name": "Family Overnight Package",
  "slug": "family-overnight-package",
  "type": "OVERNIGHT",
  "pricingMode": "FIXED",
  "basePrice": "12500.00",
  "maxGuests": 8,
  "status": "DRAFT",
  "requirements": [
    {
      "accommodationTypeId": "ce56cc18-9272-490c-900a-c459db55fef5",
      "quantity": 2
    }
  ],
  "inclusions": ["Swimming pool access"]
}
```

Populate accommodation choices using the staff accommodation-type list. Show
only active types when staff are preparing to activate a package.

When `requirements` or `inclusions` is included in a `PATCH`, it replaces the
entire existing list. Send the complete current list in its intended order.
Omitting either property leaves that list unchanged.

The backend rejects activation when:

- An accommodation type is inactive
- There are fewer active units than the required quantity
- The overnight package maximum guests exceed combined accommodation capacity
- An overnight package has no requirements or included guest count

## Staff equipment screens

### Routes

| Method | Route                                  | Purpose                         |
| ------ | -------------------------------------- | ------------------------------- |
| POST   | `/equipment-categories`                | Create a category               |
| GET    | `/equipment-categories`                | List and filter categories      |
| GET    | `/equipment-categories/:id`            | Category details                |
| PATCH  | `/equipment-categories/:id`            | Edit or deactivate a category   |
| POST   | `/equipment-types`                     | Create an equipment profile     |
| GET    | `/equipment-types`                     | List and filter profiles        |
| GET    | `/equipment-types/:id`                 | Profile and calculated stock    |
| PATCH  | `/equipment-types/:id`                 | Edit a profile or lifecycle     |
| PATCH  | `/equipment-types/:id/stock`           | Set quantity-tracked stock      |
| POST   | `/equipment-types/:id/images`          | Upload one type image           |
| PUT    | `/equipment-types/:id/images/order`    | Replace gallery order           |
| PATCH  | `/equipment-types/:id/images/:imageId` | Edit image metadata             |
| DELETE | `/equipment-types/:id/images/:imageId` | Delete image                    |
| POST   | `/equipment-assets`                    | Create an individual asset      |
| GET    | `/equipment-assets`                    | List and filter assets          |
| GET    | `/equipment-assets/:id`                | Asset details                   |
| PATCH  | `/equipment-assets/:id`                | Edit condition, status, or type |

Recommended screen order:

1. Category management
2. Equipment-type profiles
3. Quantity stock or individual assets according to `trackingMode`
4. Type activation after usable inventory exists

Do not show an asset form for `QUANTITY` types. Do not show the aggregate stock
form for `INDIVIDUAL` types.

### Equipment-type requests

An individually tracked rentable kayak profile:

```json
{
  "categoryId": "e6734efe-802d-4c48-85cc-b8ee524c23c4",
  "name": "Single Kayak",
  "description": "One-person recreational kayak",
  "trackingMode": "INDIVIDUAL",
  "capacity": 1,
  "isRentable": true,
  "rentalPrice": "350.00",
  "pricingMode": "PER_HOUR"
}
```

A quantity-tracked, non-rentable life-vest profile:

```json
{
  "categoryId": "e6734efe-802d-4c48-85cc-b8ee524c23c4",
  "name": "Adult Life Vest",
  "trackingMode": "QUANTITY",
  "isRentable": false
}
```

New profiles are always inactive with zero stock. `trackingMode` cannot be
changed later.

### Quantity stock

Set both counts together:

```json
{
  "totalQuantity": 30,
  "unavailableQuantity": 4
}
```

The profile response returns:

```json
{
  "stock": {
    "total": 30,
    "unavailable": 4,
    "available": 26
  }
}
```

`available` is calculated by the backend and must not be sent in requests.

### Individual assets

```json
{
  "equipmentTypeId": "6e5a64b5-7e6e-48bc-b13c-4b29a0245d52",
  "code": "KAYAK-001",
  "condition": "GOOD",
  "status": "AVAILABLE",
  "notes": null
}
```

Codes are normalized to uppercase. Conditions are `NEW`, `GOOD`, `FAIR`,
`POOR`, and `DAMAGED`. Statuses are `AVAILABLE`, `MAINTENANCE`, and `RETIRED`.
Display backend `400` messages when a lifecycle or stock integrity rule blocks
an update.

## Staff image gallery integration

All image routes require the matching update permission. Upload exactly one
file per request as `multipart/form-data`:

```ts
const body = new FormData();
body.append('file', file);
body.append('altText', 'Family enjoying the swimming pool');
body.append('isCover', 'true');
```

Do not set the multipart `Content-Type` header manually; the browser must add
its boundary. Accepted files are decoded JPEG, PNG, or WebP images up to 5 MB.
The server validates file content rather than trusting the extension or browser
MIME type. Gallery limits are 10 package images, 10 accommodation-type images,
and 5 equipment-type images.

The first uploaded image becomes the cover unless `isCover` is explicitly
provided. Selecting a new cover unsets the previous one. Setting `isCover` to
`false` may leave a gallery without a cover; deleting the cover promotes the
first remaining image.

Reordering replaces the whole order. Send every current image ID exactly once:

```json
{
  "imageIds": [
    "37d80af8-0542-45c8-a8c3-ea4bcba47725",
    "6779035d-8964-4920-8577-89c78495963c"
  ]
}
```

Update alt text or cover selection with at least one field:

```json
{
  "altText": "Family enjoying the swimming pool",
  "isCover": true
}
```

Upload returns `201` with one `MediaImage`, reorder returns `200` with
`{ images: MediaImage[] }`, patch returns `200` with one image, and delete
returns `204` with no body. Keep optimistic gallery changes pending until the
server succeeds because provider storage and PostgreSQL are coordinated by the
backend.

## Error handling

Use the existing common error contract:

```ts
interface ApiError {
  statusCode: number;
  message: string | string[];
  error?: string;
  errors?: Array<{
    code: string;
    message: string;
    path: Array<string | number>;
  }>;
}
```

| Status | Frontend behavior                                           |
| ------ | ----------------------------------------------------------- |
| `400`  | Show validation or package/equipment business rule          |
| `401`  | Staff route: use the existing single-refresh-and-retry flow |
| `403`  | Hide unauthorized action and show access denied             |
| `404`  | Show not found or return to the relevant list               |
| `409`  | Show conflict; refresh before retrying gallery changes      |
| `429`  | Prevent immediate retries                                   |
| `502`  | Keep local selection and show media storage unavailable     |
| `503`  | Show temporary backend/database unavailability              |

Only authenticated staff requests participate in access-token refresh. Public
customer routes should not normally return `401`; if one does, treat it as an
integration/configuration problem rather than redirecting to staff login.

For public reference/email lookups, keep `404` generic. Do not reveal whether
the reference or email was incorrect. For staff routes, a `404` can identify
the missing operational record using the API message.

## Admin frontend module map

The current backend supports these resort-side areas. Treat this as a coverage
checklist rather than a future implementation order:

1. Staff authentication, current profile, password management, and sessions.
2. Staff accounts, role permissions, and audit logs.
3. Accommodation types, units, amenities, and image galleries.
4. Packages, accommodation requirements, inclusions, pricing, and galleries.
5. Equipment categories, types, stock/assets, and type galleries.
6. Reservations, statuses, notes, expiration, occupants, and unit assignment.
7. Payment history, recording, refunds, voids, and private proof review.

Render navigation and individual actions from `user.permissions`. A hidden
button is only a user-experience decision; the backend remains authoritative
and may still return `403` after permissions change.

### Package availability

```http
GET /public/packages/:slug/availability?startDate=2026-09-05&guestCount=4
GET /public/packages/:slug/availability?startDate=2026-09-05&endDate=2026-09-07&guestCount=8
```

Day tours accept one `startDate` and must omit `endDate`. Overnight packages
require both dates; `endDate` is the checkout date and does not consume that
night. `guestCount` defaults to `1`.

Use `available` for the primary UI decision. `unavailableReasons` can contain
`DAY_TOUR_CAPACITY_EXCEEDED`, `GUEST_LIMIT_EXCEEDED`, or
`ACCOMMODATION_UNAVAILABLE`.

For day tours, `dayTourCapacity` reports the shared limit of 100, including all
pending and confirmed Basic and bundled day-tour reservations. For overnight
packages, `accommodationCapacity` reports required, active, reserved, and
available units for each accommodation type.

This endpoint is a current snapshot, not an availability hold. The backend will
check availability again while creating a reservation.

### Create a reservation

```http
POST /public/reservations
```

```json
{
  "packageId": "a909eb13-c9a5-40b3-9d59-e6ef42c1ef38",
  "startDate": "2026-09-05",
  "guestCount": 4,
  "firstName": "Maria",
  "lastName": "Santos",
  "email": "maria@example.com",
  "phone": "+63 917 123 4567",
  "specialRequests": null
}
```

For overnight reservations, also send the exclusive checkout `endDate`.
Day-tour requests must omit it. A successful request returns `201`, a
`PENDING` reservation, its price breakdown, and a booking reference such as
`MUNI-A1B2C3D4E5F60708`.

The response also contains the snapshotted deposit percentage, exact required
amount, server-calculated payment deadline, and whether the deposit is already
satisfied. Show the returned deadline instead of calculating it in the browser.
`EXPIRED` is terminal and means the unpaid hold no longer consumes capacity.

The backend checks availability again under a database lock. If availability
changed after the customer viewed the availability screen, handle `409` by
asking them to select different dates or reduce the party size.

### Look up a reservation

```http
POST /public/reservations/lookup
```

```json
{
  "bookingReference": "MUNI-A1B2C3D4E5F60708",
  "email": "maria@example.com"
}
```

Both values must match. The route deliberately uses `POST` so the email address
does not appear in URLs and ordinary access logs. Treat `404` as a generic
not-found result without revealing which value was incorrect. Creation and
lookup are rate-limited to 10 requests per minute per client.

### Submit and track payment proof

Customers do not need an account. Submit `multipart/form-data` to:

```http
POST /public/reservations/payment-submissions
```

Send `bookingReference`, `email`, exact decimal-string `amount`, controlled
`method`, optional `externalReference`, optional UUID `idempotencyKey`, and
exactly one JPEG, PNG, or WebP `file` up to 5 MB. Methods are `CASH`,
`BANK_TRANSFER`, `E_WALLET`, `CARD`, and `OTHER`; the customer UI should expose
only methods the resort accepts remotely. `CARD` never accepts card numbers or
CVVs.

Use `FormData`; do not set the multipart boundary manually. Generate one UUID
when submission begins and reuse it only for an exact retry after a timeout. A
changed amount, method, reference, or file requires a new UUID. A successful
`201` means the claim awaits review, not that the reservation is confirmed.

Retrieve the customer's submissions with JSON:

```http
POST /public/reservations/payment-submissions/lookup
```

```json
{
  "bookingReference": "MUNI-A1B2C3D4E5F60708",
  "email": "maria@example.com"
}
```

Render `PENDING`, `APPROVED`, or `REJECTED`; rejected items include
`rejectionReason`. Proof URLs are signed and expire at `proof.expiresAt`, so do
not persist them as permanent asset URLs. Reload lookup for another signed URL.
A proof submitted before the deadline pauses expiration while pending review.

### Guest-list registration

Reservation creation and lookup responses now include:

```json
{
  "occupantRegistration": {
    "expectedCount": 4,
    "registeredCount": 2,
    "complete": false
  }
}
```

Use this summary to show progress. Do not expect occupant personal details in a
normal reservation response.

Retrieve the guest list with:

```http
POST /public/reservations/occupants/lookup
```

```json
{
  "bookingReference": "MUNI-A1B2C3D4E5F60708",
  "email": "maria@example.com"
}
```

Replace the complete desired guest list with:

```http
PUT /public/reservations/occupants
```

```json
{
  "bookingReference": "MUNI-A1B2C3D4E5F60708",
  "email": "maria@example.com",
  "occupants": [
    {
      "firstName": "Maria",
      "lastName": "Santos",
      "category": "ADULT",
      "dateOfBirth": "2000-09-05",
      "email": "maria@example.com",
      "phone": "+639171234567"
    }
  ]
}
```

Only first name, last name, and `category` are required per occupant.
`dateOfBirth`, `email`, and `phone` may be omitted or `null`. When a birthday is
provided, `category` must match the guest's age on the reservation start date.

The frontend may ask whether the booking contact is attending and prefill that
person, but the backend never adds the contact automatically. Send the full
current list on every update; sending an empty list clears it. Partial lists are
allowed, and `complete` becomes true only when the number saved equals the
reservation guest count.

The booking reference and contact email must both match. Treat `404` as a
generic result and do not tell the customer which value was wrong. Treat `400`
as invalid guest data, too many occupants, an inconsistent birthday/category,
or a rejected/cancelled reservation. Public guest-list routes are limited to 10
requests per minute.

## Staff reservation integration

| Method  | Route                                | Permission            | Purpose                |
| ------- | ------------------------------------ | --------------------- | ---------------------- |
| `POST`  | `/reservations`                      | `reservations:create` | Create for a customer  |
| `GET`   | `/reservations`                      | `reservations:read`   | Search and list        |
| `GET`   | `/reservations/:id`                  | `reservations:read`   | View full details      |
| `PATCH` | `/reservations/:id/status`           | `reservations:update` | Change status          |
| `PATCH` | `/reservations/:id/notes`            | `reservations:update` | Replace staff notes    |
| `PUT`   | `/reservations/:id/assignments`      | `reservations:assign` | Replace assigned units |
| `POST`  | `/reservations/:id/payment-deadline` | `payments:review`     | Extend deadline        |

### Create a reservation as staff

Send the same request body documented under **Create a reservation** to:

```http
POST /reservations
Authorization: Bearer <access-token>
```

The backend—not the frontend—calculates availability, prices, the 50% deposit,
and the payment deadline. The reservation starts as `PENDING`, links or creates
the contact guest profile, and records the authenticated staff member in the
audit event. A successful `201` returns the complete staff reservation shape
used by `GET /reservations/:id`, so the UI can navigate directly to its detail
screen. Handle `400`, `404`, and `409` using the same field and availability
rules as public creation, and handle `403` when `reservations:create` is absent.

The list accepts `search`, `status`, `type`, `from`, `to`, `page`, and `limit`.
Search covers the booking reference, package, contact name, email, and phone.
The date range filters reservation start dates and is inclusive.

Allowed status transitions are:

```text
PENDING   -> CONFIRMED | REJECTED | CANCELLED | EXPIRED
CONFIRMED -> CANCELLED
REJECTED  -> terminal
CANCELLED -> terminal
EXPIRED   -> terminal
```

`EXPIRED` is assigned automatically when an unpaid pending deadline passes; it
is not a staff-selectable status input. Manual confirmation still requires the
verified deposit and now runs the same complete-unit assignment checks as
automatic confirmation. A `409` means suitable overnight units are not
currently available.

Sending the current status again is safe and returns the unchanged reservation.
Use `internalNotes` only on staff screens; it is intentionally excluded from
public creation and lookup responses. Clear notes by sending:

```json
{ "internalNotes": null }
```

Default role definitions give reservation create/read/update access to Admin,
Manager, and Front Desk. Superadmin also receives the permission catalog by
default. Always use the signed-in user's current permissions because a
Superadmin can customize these assignments.

### Physical unit assignment

The assignment route accepts the complete desired assignment set. Sending the
same set again is safe. An empty array clears a pending reservation, but a
confirmed overnight reservation must retain every required unit.

```json
{
  "assignments": [
    {
      "accommodationTypeId": "ce56cc18-9272-490c-900a-c459db55fef5",
      "unitIds": ["7df3616b-17ce-453b-8754-405011f62f5e"]
    }
  ]
}
```

Partial assignment is allowed while pending, so staff can select preferred
units and let the backend fill missing units after the verified deposit is
satisfied. The backend rejects inactive units, wrong accommodation types,
counts above the package requirement, and date overlaps. Day tours cannot
receive physical-unit assignments.

Staff reservation responses expose a flattened `unitAssignments` array with
the assignment ID, accommodation type, and physical unit details. A database
exclusion constraint remains the final protection against overlapping use of
the same unit.

### Staff guest and occupant integration

| Method  | Route                         | Permission      | Purpose                       |
| ------- | ----------------------------- | --------------- | ----------------------------- |
| `GET`   | `/guests`                     | `guests:read`   | Search customer profiles      |
| `GET`   | `/guests/:id`                 | `guests:read`   | Profile and booking history   |
| `PATCH` | `/guests/:id`                 | `guests:update` | Correct canonical information |
| `GET`   | `/reservations/:id/occupants` | `guests:read`   | View the full guest list      |
| `PUT`   | `/reservations/:id/occupants` | `guests:update` | Replace the full guest list   |

Staff reservation lists and details include the same `occupantRegistration`
summary shown above. Use it for incomplete-list badges and open the dedicated
occupant route only when staff need personal details. Updating a guest profile
does not rewrite historical reservation contact snapshots.

## Payment and balance integration

Public reservation creation and lookup, plus staff reservation list/detail,
include this totals-only object:

```ts
interface PaymentSummary {
  paidAmount: string;
  refundedAmount: string;
  netPaidAmount: string;
  balanceDue: string;
  state: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'REFUNDED';
}
```

Use it for balance labels and payment-state badges. Public responses never
contain payment methods, references, notes, refund reasons, staff identities,
or transaction history. Treat every money value as an exact decimal string;
use a decimal/currency library for arithmetic instead of JavaScript numbers.

### Staff payment routes

| Method | Route                        | Permission        | Purpose                  |
| ------ | ---------------------------- | ----------------- | ------------------------ |
| `GET`  | `/reservations/:id/payments` | `payments:read`   | Load balance and history |
| `POST` | `/reservations/:id/payments` | `payments:create` | Record received money    |
| `POST` | `/payments/:id/refunds`      | `payments:refund` | Record returned money    |
| `POST` | `/payments/:id/void`         | `payments:void`   | Void incorrect payment   |
| `POST` | `/payment-refunds/:id/void`  | `payments:void`   | Void incorrect refund    |

Payment and refund amounts use strings such as `"2000.00"`. Methods are
`CASH`, `BANK_TRANSFER`, `E_WALLET`, `CARD`, and `OTHER`. `CARD` only records a
payment processed by an external terminal; never collect or send card numbers
or CVVs to this backend.

Generate a UUID `idempotencyKey` when the user starts a payment or refund
submission. Reuse that key only when retrying the exact same request after a
timeout. Generate a new key for a changed amount, method, date, or other input.
A reused key with different data returns `409`.

Payments may be recorded only while the reservation is `PENDING` or
`CONFIRMED`. A payment cannot exceed `balanceDue`, and active refunds cannot
exceed the selected payment. Void and refund requests require a reason. Keep
the dialog open after `409`, reload the payment history, and let staff review
the new balance before trying again.

Every verified ledger mutation reevaluates a pending reservation. Recording a
payment or voiding a refund can satisfy the deposit and trigger automatic
confirmation/unit assignment. A later refund or void does not automatically
reverse an already confirmed reservation; staff must handle cancellation as a
separate operational decision.

Front Desk has read/create by default but not refund/void. Manager, Admin, and
Superadmin have all four by default. Continue to render actions from the
authenticated user's permissions because Superadmin can customize roles.

### Staff payment-proof review

These routes require `payments:review`, granted by default to Superadmin,
Admin, and Manager—not Front Desk:

| Method | Route                              | Purpose                     |
| ------ | ---------------------------------- | --------------------------- |
| `GET`  | `/payment-submissions`             | Paginated review queue      |
| `GET`  | `/payment-submissions/:id`         | Details and signed proof    |
| `POST` | `/payment-submissions/:id/approve` | Create one verified payment |
| `POST` | `/payment-submissions/:id/reject`  | Reject with `reason`        |

Use these exact response models:

```ts
type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'E_WALLET' | 'CARD' | 'OTHER';

type PaymentSubmissionStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

interface PaymentProofAccess {
  url: string;
  expiresAt: string; // ISO date-time
}

interface PaymentSubmissionReviewer {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

interface StaffPaymentSubmission {
  id: string;
  amount: string; // exact two-decimal money string
  method: PaymentMethod;
  externalReference: string | null;
  status: PaymentSubmissionStatus;
  submittedAt: string; // ISO date-time
  reviewedAt: string | null;
  rejectionReason: string | null;
  proof: PaymentProofAccess;
  reservation: {
    id: string;
    bookingReference: string;
    contactName: string;
    contactEmail: string;
    totalAmount: string;
    requiredDepositAmount: string;
    paymentDeadline: string; // ISO date-time
  };
  reviewedBy: PaymentSubmissionReviewer | null;
  paymentId: string | null;
}

interface StaffPaymentSubmissionListResponse {
  data: StaffPaymentSubmission[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
```

Response mapping:

| Route                                   | Response model                       |
| --------------------------------------- | ------------------------------------ |
| `GET /payment-submissions`              | `StaffPaymentSubmissionListResponse` |
| `GET /payment-submissions/:id`          | `StaffPaymentSubmission`             |
| `POST /payment-submissions/:id/approve` | `StaffPaymentSubmission`             |
| `POST /payment-submissions/:id/reject`  | `StaffPaymentSubmission`             |

The queue defaults to `status=PENDING`; it also accepts `APPROVED` or `REJECTED`
plus `page` and `limit`. Queue/detail records include the reservation reference,
contact summary, amount, method, external reference, review metadata, resulting
`paymentId`, and a signed proof URL. Proof URLs last five minutes and must be
reloaded after `proof.expiresAt`.

Disable approve/reject while a request is running. On `409`, reload the record:
another staff member already reviewed it or its amount no longer fits the
current reservation balance. Approval is immutable and creates exactly one
verified ledger payment. Rejection is immutable, creates no payment, and
requires:

```json
{ "reason": "Payment reference does not match the submitted proof" }
```

Approval may immediately confirm the reservation. Overnight bookings preserve
valid manual assignments and fill missing units by code. If units are
unavailable, the verified payment remains recorded and the reservation remains
`PENDING`; show an assignment task rather than asking the customer to pay again.
After approval, reload `GET /reservations/:id`. A pending reservation with
`deposit.satisfied=true` requires staff assignment follow-up.

Authorized staff can extend an eligible pending deadline with:

```http
POST /reservations/:id/payment-deadline
```

```json
{
  "paymentDeadline": "2026-09-07T10:00:00+08:00",
  "reason": "Customer requested additional bank-processing time"
}
```

This requires `payments:review`. The deadline must be later than both the
current deadline and the current time, and cannot be more than 30 days from the
time of the request.
