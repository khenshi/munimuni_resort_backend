# Route Integration Status

Last reconciled: August 29, 2026

This document tracks established frontend usage across the complete backend.
`frontend-integration-guide.md` now contains only the newest integration
changes. A route is **connected** only when production frontend code calls it
and exposes an honest user workflow. Route visibility and actions remain
permission-driven, and the backend remains authoritative.

All browser API requests use the same-origin `/api/backend` proxy. The Next.js
server forwards them to the server-only `BACKEND_API_URL`.

## Connected backend routes

### Authentication

| Method | API route               | Frontend usage                                                   |
| ------ | ----------------------- | ---------------------------------------------------------------- |
| `POST` | `/auth/login`           | Staff login and automatic login after a required password change |
| `POST` | `/auth/refresh`         | Startup session restoration and one-time `401` recovery          |
| `POST` | `/auth/logout`          | Current-session logout                                           |
| `POST` | `/auth/change-password` | Required temporary-password replacement                          |

### Staff administration and audit

| Method  | API route                   | Frontend usage                            |
| ------- | --------------------------- | ----------------------------------------- |
| `GET`   | `/users`                    | Paginated staff list, search, and filters |
| `GET`   | `/users/:id`                | Staff account details                     |
| `POST`  | `/users`                    | Create a staff account                    |
| `PATCH` | `/users/:id`                | Update name, email, or role               |
| `PATCH` | `/users/:id/status`         | Suspend or reactivate an account          |
| `POST`  | `/users/:id/reset-password` | Assign a temporary password               |
| `GET`   | `/roles`                    | Load backend-authorized role options      |
| `GET`   | `/audit-logs`               | Audit filters, pagination, and details    |

### Public catalog

| Method | API route                     | Frontend usage                                |
| ------ | ----------------------------- | --------------------------------------------- |
| `GET`  | `/public/accommodation-types` | Public accommodation catalog                  |
| `GET`  | `/public/packages`            | Filtered and paginated active package catalog |
| `GET`  | `/public/packages/:slug`      | Public package details by slug                |

### Accommodation administration

| Method   | API route                                  | Frontend usage                              |
| -------- | ------------------------------------------ | ------------------------------------------- |
| `GET`    | `/amenities`                               | Search, filter, and paginate amenities      |
| `POST`   | `/amenities`                               | Create an amenity                           |
| `PATCH`  | `/amenities/:id`                           | Edit or change amenity lifecycle            |
| `GET`    | `/accommodation-types`                     | Search, filter, and paginate types          |
| `GET`    | `/accommodation-types/:id`                 | Type details and gallery refresh            |
| `POST`   | `/accommodation-types`                     | Create an inactive type                     |
| `PATCH`  | `/accommodation-types/:id`                 | Edit details, amenities, and lifecycle      |
| `POST`   | `/accommodation-types/:id/images`          | Upload one type image                       |
| `PUT`    | `/accommodation-types/:id/images/order`    | Replace the complete gallery order          |
| `PATCH`  | `/accommodation-types/:id/images/:imageId` | Edit alt text or select a cover             |
| `DELETE` | `/accommodation-types/:id/images/:imageId` | Delete an image with confirmation           |
| `GET`    | `/accommodation-units`                     | Search, filter, and paginate physical units |
| `GET`    | `/accommodation-units/:id`                 | Physical-unit details                       |
| `POST`   | `/accommodation-units`                     | Create a physical unit                      |
| `PATCH`  | `/accommodation-units/:id`                 | Edit unit details or operational status     |

### Package administration

| Method   | API route                       | Frontend usage                           |
| -------- | ------------------------------- | ---------------------------------------- |
| `GET`    | `/packages`                     | Search, filter, and paginate packages    |
| `GET`    | `/packages/:id`                 | Package details and gallery refresh      |
| `POST`   | `/packages`                     | Create a draft package                   |
| `PATCH`  | `/packages/:id`                 | Edit composition, pricing, and lifecycle |
| `POST`   | `/packages/:id/images`          | Upload one package image                 |
| `PUT`    | `/packages/:id/images/order`    | Replace the complete gallery order       |
| `PATCH`  | `/packages/:id/images/:imageId` | Edit alt text or select a cover          |
| `DELETE` | `/packages/:id/images/:imageId` | Delete an image with confirmation        |

### Equipment administration

| Method   | API route                              | Frontend usage                               |
| -------- | -------------------------------------- | -------------------------------------------- |
| `GET`    | `/equipment-categories`                | Search, filter, and paginate categories      |
| `GET`    | `/equipment-categories/:id`            | Category details                             |
| `POST`   | `/equipment-categories`                | Create a category                            |
| `PATCH`  | `/equipment-categories/:id`            | Edit or change category lifecycle            |
| `GET`    | `/equipment-types`                     | Filter profiles and display calculated stock |
| `GET`    | `/equipment-types/:id`                 | Profile details and gallery refresh          |
| `POST`   | `/equipment-types`                     | Create an inactive profile                   |
| `PATCH`  | `/equipment-types/:id`                 | Edit profile policy or lifecycle             |
| `PATCH`  | `/equipment-types/:id/stock`           | Set quantity-tracked stock                   |
| `POST`   | `/equipment-types/:id/images`          | Upload one type image                        |
| `PUT`    | `/equipment-types/:id/images/order`    | Replace the complete gallery order           |
| `PATCH`  | `/equipment-types/:id/images/:imageId` | Edit alt text or select a cover              |
| `DELETE` | `/equipment-types/:id/images/:imageId` | Delete an image with confirmation            |
| `GET`    | `/equipment-assets`                    | List individually tracked assets             |
| `GET`    | `/equipment-assets/:id`                | Individual asset details                     |
| `POST`   | `/equipment-assets`                    | Create an individual asset                   |
| `PATCH`  | `/equipment-assets/:id`                | Edit identity, condition, or lifecycle       |

### Reservations and unit assignment

| Method  | API route                            | Frontend usage                                     |
| ------- | ------------------------------------ | -------------------------------------------------- |
| `GET`   | `/reservations`                      | Search, filter, date-filter, and paginate bookings |
| `GET`   | `/reservations/:id`                  | Full reservation, deposit, and expiration details  |
| `PATCH` | `/reservations/:id/status`           | Allowed manual status transitions                  |
| `PATCH` | `/reservations/:id/notes`            | Replace or clear internal notes                    |
| `PUT`   | `/reservations/:id/assignments`      | Replace the complete physical-unit assignment set  |
| `POST`  | `/reservations/:id/payment-deadline` | Extend a pending payment deadline with a reason    |

Automatic expiration and deposit-triggered confirmation/unit assignment are
displayed from refreshed backend reservation responses; the frontend does not
attempt to reproduce those backend state transitions.

### Guests and occupants

| Method  | API route                     | Frontend usage                              |
| ------- | ----------------------------- | ------------------------------------------- |
| `GET`   | `/guests`                     | Search and paginate canonical guest records |
| `GET`   | `/guests/:id`                 | Guest profile and reservation history       |
| `PATCH` | `/guests/:id`                 | Correct canonical guest information         |
| `GET`   | `/reservations/:id/occupants` | Load the reservation's full guest list      |
| `PUT`   | `/reservations/:id/occupants` | Replace the complete guest list             |

### Payments and proof review

| Method | API route                          | Frontend usage                              |
| ------ | ---------------------------------- | ------------------------------------------- |
| `GET`  | `/reservations/:id/payments`       | Balance and verified transaction history    |
| `POST` | `/reservations/:id/payments`       | Record an externally collected payment      |
| `POST` | `/payments/:id/refunds`            | Record a refund with idempotency            |
| `POST` | `/payments/:id/void`               | Void an incorrect payment                   |
| `POST` | `/payment-refunds/:id/void`        | Void an incorrect refund                    |
| `GET`  | `/payment-submissions`             | Paginated payment-proof review queue        |
| `GET`  | `/payment-submissions/:id`         | Submission details and signed proof access  |
| `POST` | `/payment-submissions/:id/approve` | Approve proof and create a verified payment |
| `POST` | `/payment-submissions/:id/reject`  | Reject proof with a required reason         |

Ledger and proof mutations reload reservation/payment state so automatic
confirmation and assignment results come from the backend response rather than
frontend assumptions.

## Contract routes not currently connected

These routes are documented by the integration guide but have no production
frontend workflow yet.

### Staff reservation creation

| Method | API route       | Current frontend status                                 |
| ------ | --------------- | ------------------------------------------------------- |
| `POST` | `/reservations` | Backend ready; administrative create form not wired yet |

This authenticated route uses the same availability, pricing, deposit,
payment-deadline, and guest-profile rules as public creation. It requires
`reservations:create` and returns the complete staff reservation response.

### Public reservation workflow

| Method | API route                                         | Current frontend status                      |
| ------ | ------------------------------------------------- | -------------------------------------------- |
| `GET`  | `/public/packages/:slug/availability`             | Package detail shows an unavailable notice   |
| `POST` | `/public/reservations/quote`                      | Live quote is not implemented                |
| `POST` | `/public/reservations`                            | Reservation creation is not implemented      |
| `POST` | `/public/reservations/lookup`                     | Public lookup is not implemented             |
| `POST` | `/public/reservations/occupants/lookup`           | Public guest-list lookup is not implemented  |
| `PUT`  | `/public/reservations/occupants`                  | Public guest registration is not implemented |
| `POST` | `/public/reservations/payment-submissions`        | Proof upload is not implemented              |
| `POST` | `/public/reservations/payment-submissions/lookup` | Proof tracking is not implemented            |

### Authentication and diagnostics

| Method  | API route          | Current frontend status                           |
| ------- | ------------------ | ------------------------------------------------- |
| `GET`   | `/auth/me`         | Not used; refresh restores the authenticated user |
| `PATCH` | `/auth/me`         | Personal-profile editing is not wired             |
| `POST`  | `/auth/logout-all` | No “log out all devices” control                  |
| `GET`   | `/health/live`     | Manual diagnostics only                           |
| `GET`   | `/health/ready`    | Manual database-readiness diagnostics only        |

### Role-permission customization

| Method | API route                 | Current frontend status                    |
| ------ | ------------------------- | ------------------------------------------ |
| `GET`  | `/permissions`            | Permission catalog is not loaded by the UI |
| `PUT`  | `/roles/:key/permissions` | Role permission editing is not wired       |

### Resort settings

| Method  | API route   | Current frontend status           |
| ------- | ----------- | --------------------------------- |
| `GET`   | `/settings` | Settings screen is not connected  |
| `PATCH` | `/settings` | Settings editing is not connected |

Swagger routes (`GET /docs` and `GET /docs-json`) are development references,
not application workflows.

## Frontend application routes

### Connected to backend data

| Frontend route            | Integration status                                              |
| ------------------------- | --------------------------------------------------------------- |
| `/login`                  | Staff authentication                                            |
| `/change-password`        | Required password change                                        |
| `/staff-access`           | Staff and role administration                                   |
| `/audit-logs`             | Permission-guarded audit history                                |
| `/accommodations`         | Amenity administration                                          |
| `/accommodations/types`   | Type administration and galleries                               |
| `/accommodations/units`   | Physical-unit administration                                    |
| `/packages`               | Package administration and galleries                            |
| `/equipment`              | Equipment-category administration                               |
| `/equipment/types`        | Profile, stock, and gallery administration                      |
| `/equipment/assets`       | Individually tracked asset administration                       |
| `/bookings`               | Reservations, expiration, notes, occupants, and unit assignment |
| `/guests`                 | Guest directory, profiles, history, and corrections             |
| `/payments`               | Payment ledger and payment-proof review                         |
| `/catalog`                | Public accommodation and package browsing                       |
| `/catalog/packages/:slug` | Public package details; availability remains disconnected       |

`/dashboard` is an authenticated shell overview but does not invent or load
unsupported operational metrics.

### Honest skeleton routes

| Frontend route  | Backend capability not covered by the current guide               |
| --------------- | ----------------------------------------------------------------- |
| `/front-desk`   | Check-in/out, arrivals, departures, walk-ins, waivers, settlement |
| `/inventory`    | Stock, movements, expiration, alerts, and reconciliation          |
| `/housekeeping` | Tasks, assignments, room readiness, and maintenance reports       |
| `/hris`         | Employee records, schedules, attendance, leave, and payroll       |

The booking page's administrative “Add reservation” action can now be connected
to authenticated `POST /reservations`. Do not use public
`POST /public/reservations` for this staff workflow.

## Comparison rule

When comparing this file with live Swagger:

- A route in **Connected backend routes** should exist with the documented
  method, path, authentication, permission, request, and response schema.
- A route in **Contract routes not currently connected** exists in the agreed
  contract but still needs a frontend workflow.
- A backend route absent from both sections is not represented in the current
  frontend contract and should be reviewed before integration.
- Do not infer frontend support merely because a similarly named page or
  disabled control exists.
