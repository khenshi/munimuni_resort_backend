# Customer Booking Site Integration

## Readiness

The backend is ready to connect to the customer booking site for the current
release. It supports the complete manual-payment workflow:

1. Browse active packages and images.
2. Check date and guest availability.
3. Create a pending reservation without a customer account.
4. Show the booking reference, price, 50% deposit, and payment deadline.
5. Register guest/occupant details now or later.
6. Upload a private payment proof.
7. Track proof review and reservation status using booking reference plus email.
8. Confirm automatically after staff verifies enough payment and required
   overnight units are available.

The backend does not yet provide payment-gateway checkout, email/SMS delivery,
customer accounts, or customer self-service cancellation/modification. Keep
those controls out of the first customer UI. Payment verification is currently
performed by resort staff.

## Environment setup

Configure one public frontend variable. Do not expose database, JWT, or
Cloudinary credentials:

```env
VITE_API_BASE_URL=https://your-backend.example/api/v1
```

For Next.js, use the equivalent `NEXT_PUBLIC_API_BASE_URL`. Add every deployed
customer-site origin to the backend's comma-separated `CORS_ORIGINS` and
redeploy after changing it. Use the exact origin without a trailing path:

```env
CORS_ORIGINS=https://booking.example.com,https://resort.example.com
```

The customer routes are public and require no JWT. Do not call staff auth or
store staff tokens in the customer application.

## Recommended frontend structure

Keep the integration small:

```text
src/
  api/
    client.ts
    packages.ts
    reservations.ts
    occupants.ts
    payment-submissions.ts
  features/
    packages/
    booking/
    booking-lookup/
    guest-registration/
    payment-proof/
```

Use one API client for base URL, JSON parsing, timeouts, and error conversion.
Do not add a complex state-management system only for API calls; the framework's
normal server data/loading primitives are sufficient.

## Public API sequence

All paths below are relative to `VITE_API_BASE_URL`.

### 1. List packages

```http
GET /public/packages?type=DAY_TOUR&page=1&limit=20
```

`type` is optional and accepts `DAY_TOUR` or `OVERNIGHT`. The response is:

```ts
interface Page<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
```

Only active packages are returned. Use the ordered `images` array for package
galleries. Overnight requirements include accommodation-type images.

Load one package by its URL-safe slug:

```http
GET /public/packages/:slug
```

Money fields are decimal strings. Basic day tours expose weekday and weekend
per-person prices. Fixed day tours expose a package `basePrice`; for overnight
packages, `basePrice` is the price per night.

### 2. Check availability

Day tour:

```http
GET /public/packages/basic-day-tour/availability?startDate=2026-09-05&guestCount=4
```

Overnight:

```http
GET /public/packages/family-overnight/availability?startDate=2026-09-05&endDate=2026-09-07&guestCount=6
```

Use `available` as the booking decision. Possible `unavailableReasons` are:

- `GUEST_LIMIT_EXCEEDED`
- `DAY_TOUR_CAPACITY_EXCEEDED`
- `ACCOMMODATION_UNAVAILABLE`
- `ACCOMMODATION_UNAVAILABLE`

Availability is a current snapshot, not a hold. Reservation creation checks it
again transactionally, so the create request can still return `409`.

Date rules:

- Send dates as `YYYY-MM-DD`.
- Day tours send only `startDate`. A day tour with cottage requirements can
  return both shared `dayTourCapacity` and `accommodationCapacity` details.
- Overnight bookings require `endDate` after `startDate`.
- Overnight `endDate` is the exclusive checkout date.

### 3. Request a quote

```http
POST /public/reservations/quote
Content-Type: application/json
```

```json
{
  "packageId": "a909eb13-c9a5-40b3-9d59-e6ef42c1ef38",
  "startDate": "2026-09-10",
  "endDate": "2026-09-13",
  "guestCount": 8
}
```

The response contains current `availability`, server-calculated `pricing`, and
the required `deposit`. For overnight packages, use `stay.numberOfNights`,
`pricing.basePricePerNight`, and `pricing.packageSubtotal`. The quote creates no
booking and holds no inventory. Debounce calls while dates or guest count are
being edited; creation always rechecks the values transactionally.

### 4. Create the reservation

```http
POST /public/reservations
Content-Type: application/json
```

```json
{
  "packageId": "a909eb13-c9a5-40b3-9d59-e6ef42c1ef38",
  "startDate": "2026-09-05",
  "guestCount": 4,
  "firstName": "Maria",
  "lastName": "Santos",
  "email": "maria@example.com",
  "phone": "+639171234567",
  "specialRequests": null
}
```

Add `endDate` for an overnight package. A successful request returns `201` and
a server-priced reservation. Never calculate the authoritative total or
deposit only in the browser.

Persist or display these response values carefully:

- `bookingReference`: required for every later public operation
- `status`: initially `PENDING`
- `pricing.totalAmount`: official booking total
- `stay.numberOfNights`: `0` for day tours and the charged night count for
  overnight stays
- `deposit.requiredAmount`: amount needed for confirmation
- `deposit.paymentDeadline`: server-generated deadline
- `deposit.satisfied`: whether enough verified payment exists
- `paymentSummary`: safe totals without transaction details
- `occupantRegistration`: guest-list completion progress

Strongly prompt the customer to save or screenshot the booking reference. The
backend does not yet email it automatically.

### 5. Look up a reservation

```http
POST /public/reservations/lookup
Content-Type: application/json
```

```json
{
  "bookingReference": "MUNI-A1B2C3D4E5F60708",
  "email": "maria@example.com"
}
```

Use `POST`, not a query string, so customer email does not appear in URLs and
ordinary access logs. Normalize visually if useful, but the backend already
trims/lowercases email and trims/uppercases booking references.

Status meaning:

| Status      | Customer message                                                |
| ----------- | --------------------------------------------------------------- |
| `PENDING`   | Awaiting verified deposit or accommodation assignment           |
| `CONFIRMED` | Deposit verified and booking confirmed                           |
| `REJECTED`  | Resort rejected the booking; contact the resort                  |
| `CANCELLED` | Booking was cancelled                                            |
| `EXPIRED`   | Payment window ended without an eligible pending proof/payment   |

### 6. Register occupants

Retrieve the list:

```http
POST /public/reservations/occupants/lookup
```

Replace the complete current list:

```http
PUT /public/reservations/occupants
Content-Type: application/json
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

Only `firstName`, `lastName`, and `category` are required. Optional values may
be omitted or `null`. When `dateOfBirth` is supplied, `ADULT`/`MINOR` must match
the guest's age on the reservation start date. Always send the complete desired
list; this is replacement, not append. It cannot exceed `guestCount`.

### 7. Submit payment proof

```http
POST /public/reservations/payment-submissions
Content-Type: multipart/form-data
```

```ts
const form = new FormData();
form.append('bookingReference', bookingReference);
form.append('email', email);
form.append('amount', '2500.00');
form.append('method', 'E_WALLET');
form.append('externalReference', 'GCASH-123456789');
form.append('idempotencyKey', crypto.randomUUID());
form.append('file', proofFile);

await fetch(`${API_BASE_URL}/public/reservations/payment-submissions`, {
  method: 'POST',
  body: form,
});
```

Do not manually set `Content-Type`; the browser must add the multipart
boundary. Accepted formats are decoded JPEG, PNG, and WebP images up to 5 MB.
Client-side checks improve UX but do not replace backend validation.

Methods are `CASH`, `BANK_TRANSFER`, `E_WALLET`, `CARD`, and `OTHER`. Only show
methods the resort actually accepts from online customers. Never collect card
numbers or CVVs; `CARD` means an externally processed payment only.

Generate one UUID when submission begins. Reuse it only for the exact same
retry after a timeout. Generate a new UUID if amount, method, reference, or file
changes. `201` means submitted for review—not approved.

### 8. Track payment-proof review

```http
POST /public/reservations/payment-submissions/lookup
Content-Type: application/json
```

```json
{
  "bookingReference": "MUNI-A1B2C3D4E5F60708",
  "email": "maria@example.com"
}
```

Submission statuses are `PENDING`, `APPROVED`, and `REJECTED`. Show
`rejectionReason` only when rejected. An approved proof creates verified money;
refresh reservation lookup afterward to see updated `paymentSummary`, deposit,
and reservation status.

`proof.url` is private and short-lived. It expires at `proof.expiresAt`; do not
save it in application state longer than necessary or treat it as permanent.

## Suggested page flow

```text
Package list
  -> Package details
  -> Date/guest availability
  -> Contact and booking form
  -> Booking success/reference
  -> Guest registration (optional now, finish later)
  -> Deposit instructions and proof upload
  -> Booking lookup/status page
```

The lookup page can contain tabs for booking summary, occupants, and payment
proofs. Require booking reference plus email again when restoring the page;
avoid persisting customer personal data indefinitely in `localStorage`.

## API client and errors

JSON requests should send `Accept: application/json` and
`Content-Type: application/json`. Public routes do not require cookies or
`Authorization`.

Standard errors follow:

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

Handle these statuses:

| Status | Frontend behavior                                                   |
| ------ | ------------------------------------------------------------------- |
| `400`  | Show field/business validation; map `errors[].path` to inputs       |
| `404`  | Show one generic booking/package not-found message                  |
| `409`  | Refresh availability/balance and ask the customer to review changes |
| `429`  | Stop retries and ask the customer to wait                           |
| `502`  | Proof storage failed; retain the form and allow a later retry        |

Do not reveal whether the booking reference or email caused a lookup failure.
Do not automatically retry `POST` requests unless using the same proof
idempotency key and exact payload.

## Money, dates, and security

- Treat every money value as a decimal string; use a currency/decimal library.
- Format display currency only at the UI boundary.
- Use API-provided totals, deposit amount, status, and deadline as authoritative.
- Render dates in `Asia/Manila`, but submit booking dates as `YYYY-MM-DD`.
- Never expose Cloudinary API credentials, database URLs, JWT secrets, or staff
  access tokens in customer frontend variables.
- Never put contact email, proof data, or occupant information in analytics,
  console logs, URLs, or error-reporting breadcrumbs.
- Add privacy consent and explain why guest and payment-proof data are collected.

## Pre-launch checklist

- The deployed customer origin is included in backend `CORS_ORIGINS`.
- `VITE_API_BASE_URL` or equivalent ends with `/api/v1`.
- Package list, details, images, and both package types render correctly.
- Day-tour and overnight date rules are enforced in the form.
- A `409` from final booking creation returns the customer to availability.
- Booking reference and deposit deadline are prominent on success.
- Reservation lookup works after a page reload and on another device.
- Occupant replacement sends the complete list and respects `guestCount`.
- Proof client validation matches JPEG/PNG/WebP and 5 MB.
- Multipart upload lets the browser set its own boundary.
- Proof submission does not claim the reservation is already confirmed.
- Approved/rejected proof states and rejection reasons render correctly.
- `EXPIRED`, `CANCELLED`, and `REJECTED` disable further payment/guest actions.
- `400`, `404`, `409`, `429`, `502`, offline, and timeout states have usable UI.
- No secrets or personal information appear in browser logs or analytics.

## Intentionally deferred

- Automated payment-gateway checkout and webhook verification
- Customer login/accounts
- Email/SMS booking references, reminders, and status notifications
- Customer cancellation or date/package modification
- Automated refunds
- Offline booking synchronization

These are future enhancements. They do not block launching the current
customer booking site with manual staff payment-proof review.
