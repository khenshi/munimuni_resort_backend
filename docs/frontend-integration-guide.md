# Frontend Integration Guide — Notifications, Authentication and Bookings

This guide covers staff notifications, guest transactional email, staff password
recovery, walk-in bookings, shared payment evidence, and public reference-only lookup. Swagger at
`<backend-base-url>/api/v1/docs` defines the generated request and response
schemas; this guide describes the workflow rules the frontend must preserve.

Use the configured backend base URL and API prefix (`/api/v1` by default). Dates
use `YYYY-MM-DD`, and clock values use `HH:mm` in `Asia/Manila`. Send only
fields documented by Swagger, and handle validation, authentication,
permission, conflict, and throttling responses explicitly.

## Guest and staff notifications

Guests receive transactional emails through Resend at the booking/request contact
email. Staff receive an in-app inbox only. Guests continue booking without
accounts; walk-ins without an email remain valid and receive no email.

| Event group | Guest emails | Staff inbox recipients |
| --- | --- | --- |
| Booking requests | Received/pending review, reconciliation required, rejected | Active users with `payments:review` |
| Confirmed bookings, cancellation and expiration | Confirmation and status updates | Active users with `reservations:read` |
| Check-in and checkout | Recorded arrival/departure | Active users with `reservations:read` |
| Booking changes | Accommodation, occupant, payment-deadline and added-charge changes | Relevant reservation/payment permission holders |
| Payments | Recorded/voided payments, proof decisions, refunds and refund corrections | Active payment readers or reviewers, according to the event |
| Rental payments | Prepaid issuance/extension, recorded/voided payments and added rental charges | Active users with `rentals:read` |
| Housekeeping assignment | None | New assignee and previous assignee when reassigned/cleared |
| Published duties and schedules | None | Affected linked staff accounts, including changed shifts, day offs and removed duties |
| Duties released for approved leave | None | The affected linked staff account |

Staff profiles without a linked active login account have no inbox delivery.
Draft roster edits and unchanged roster entries are silent. Publishing the same
roster version again does not notify again. Internal booking notes, private
proofs, personnel details and approval/correction reasons are excluded from
notification messages. Initial booking-proof submission never announces a
confirmed booking; confirmation follows approval.

### Staff inbox API

All routes require a staff access JWT and a live active session. Every account
can access its own inbox without a new permission grant; current operational
permissions and the current linked staff profile filter each item's visibility.
No route accepts another recipient's user ID. Forced-password-change accounts
must change their password before accessing the inbox.

| Route under `/api/v1` | Success |
| --- | --- |
| `GET /notifications?page=1&limit=20&unreadOnly=true` | `200` `{data, pagination}` |
| `GET /notifications/unread-count` | `200` `{unreadCount}` |
| `PATCH /notifications/:id/read` | `204` |
| `PATCH /notifications/read-all` | `204` |

`page` defaults to 1, `limit` to 20 (maximum 100), and `unreadOnly` to false.
Items are ordered by `createdAt` and ID descending and contain `id`, `type`,
`title`, `message`, `resourceType`, `resourceId`, `createdAt`, and nullable
`readAt`. Swagger enumerates all supported event and resource types. Recipient
addresses, delivery state, provider responses and internal event keys are never
returned. Mark-read is idempotent. Mark-all affects only visible notifications
created at or before the request cutoff; alerts arriving later remain unread.

Render a notification bell with its unread count and an inbox showing the safe
returned title/message and notification time. Poll the count about every 30
seconds while the authenticated app is visible; refresh the list when opening
the inbox or returning to the app. Pause polling on hidden tabs and on logout,
and clear cached notifications when the account changes. Refresh the count/list
after marking items read; opening the inbox alone does not mark everything read.
This version uses REST polling and does not provide push or live socket events.

Use `resourceType` and `resourceId` to navigate to the existing relevant screen.
`RESERVATION` opens booking details, `BOOKING_PAYMENT_REQUEST` and
`PAYMENT_SUBMISSION` open their review screens, `EQUIPMENT_RENTAL` opens rental
details, and `HOUSEKEEPING_TASK` opens task details. `DUTY_ROSTER` and
`STAFF_LEAVE` schedule alerts open the employee's own duties/calendar screen;
do not send employee accounts to manager-only roster drafts or leave approval
screens. Fetch current resource details after navigation: notification messages
are historical snapshots and grant no additional access.

Handle `400` for invalid IDs/query fields, `401` for an invalid/revoked session,
`403` for a required password change, `404` for another user's or inaccessible
notification, `429` for global IP throttling, and `503` when notifications are
disabled. Permissions removed or staff profiles unlinked/ended hide affected
historical items and remove them from visible unread counts.

### Delivery and rollout

Migration `20261003040000_notifications` creates notification events, per-user
inbox records, and a guest email outbox. Apply it to an approved target before
enabling notifications. Set `NOTIFICATIONS_ENABLED=true` for the staff inbox
and event capture. Guest email capture additionally requires
`NOTIFICATION_EMAIL_ENABLED=true`, `RESEND_API_KEY`, and `RESEND_FROM_EMAIL`
(a verified sender address). Set `NOTIFICATION_WORKER_ENABLED=true` on the
backend process that should drain the guest email outbox. All three flags
default to false. Enabling the worker requires both other flags; staff email is
never enabled by these settings. Events that occur while capture or email is
disabled are not backfilled later.

Events and inbox/outbox records are saved in the same transaction as the
business change. Persistence errors roll back that change; provider failures
happen after commit and leave bookings/payments/tasks intact. Email envelopes
are saved at enqueue time, so sender or template configuration changes cannot
alter a retry. Delivery workers claim one record with a 30-second lease and
database row locking. Expired leases can be reclaimed; stale workers cannot
overwrite a new lease. One process drains at most one email at a time on a
one-second poll.

Emails use a five-second request timeout and stable Resend idempotency keys.
Temporary failures use up to six total attempts with exponential backoff and
numeric rate-limit `Retry-After` delays; permanent provider rejection is terminal.
Work expires after 23 hours, keeping retries within
[Resend's documented 24-hour idempotency window](https://resend.com/changelog/idempotency-keys).
Expired and exhausted work remains `FAILED` for operational inspection; no
manual retry or delivery-management API is exposed. `ACCEPTED` means provider
acceptance, not confirmed inbox delivery. Timeout/crash outcomes may be uncertain;
bounces, delivery receipts, SMS and browser push are outside this version.

Automated tests mock provider calls and persistence. Database migration/locking
checks and live email delivery have not been run. Development reset fixtures
cover read/unread inbox entries and all outbox states with expired or terminal
sample deliveries; starting the worker cannot send those sample emails.

## Staff password recovery with email OTP

Email recovery supports all active staff login accounts, including superadmins
and accounts with temporary passwords. Customers do not have login accounts;
suspended accounts cannot regain access through recovery.

All three routes require an `Origin` header matching the configured staff
frontend origin and JSON bodies. They are public and do not require a JWT.

| Route under `/api/v1/auth` | Body | Success |
| --- | --- | --- |
| `POST /forgot-password` | `{email}` | `202` with `{message}` |
| `POST /verify-password-reset-otp` | `{email, otp}` | `200` with `{resetToken, expiresAt}` |
| `POST /reset-password` | `{resetToken, newPassword}` | `204`; refresh cookie cleared |

1. Collect the staff account email, then call `/forgot-password`. Always show
   the returned generic confirmation: it does not confirm that an account
   exists or that an email was delivered. The response takes at least three
   seconds; keep submission disabled while it is pending.
2. Show a six-digit code field and a 60-second resend countdown. Send `otp` as
   a string so leading zeros survive. Codes expire after 10 minutes. Accepted
   resend requests replace earlier codes and reset tokens. Account limits are
   five sends and five incorrect OTP attempts per hour; resending does not
   clear the incorrect-attempt count. Limited sends return the same generic
   confirmation, so a `202` response is not proof of a new code.
3. On successful verification, keep the reset token in memory only. Do not
   put it in local storage, URLs, analytics, or logs. Verification consumes
   the OTP; the reset token expires after five minutes. Refreshing or closing
   the page requires starting recovery again.
4. Collect and confirm the new password locally, then send only `resetToken`
   and `newPassword`. The password must contain 12–128 characters and differ
   from the current password. After `204`, clear the frontend authentication
   state and return to login; recovery does not issue login tokens.

Handle `400` for invalid input or invalid/expired/consumed credentials and for
reuse of the current password. The current-password rejection preserves the
reset token so the user can choose another password before it expires. Handle
`403` for an untrusted origin, `429` for IP throttling, and `503` when recovery
is disabled. Request/reset routes allow five requests per minute per IP;
verification allows ten. Show a retry path rather than revealing account
existence or status.

A successful reset clears the temporary-password requirement and revokes all
sessions. Every protected request now validates its live session; old access
JWTs are rejected after revocation even if their JWT expiry has not passed.
Requests already underway may finish. This also makes logout, administrator
resets, role-change session revocation, suspension, and HRIS offboarding take
effect on subsequent authenticated requests. Email/password changes,
suspension, and offboarding invalidate pending recovery credentials.

Authenticated `/auth/change-password` and administrator temporary-password
reset routes retain their separate authorization and workflows.

### Backend rollout

Apply `20261003030000_password_recovery` with `prisma migrate deploy` only to an
approved target before deploying the updated backend, even while recovery is
disabled: existing password changes and offboarding now invalidate records in
this table. Then set `PASSWORD_RECOVERY_ENABLED=true`,
`RESEND_API_KEY`, `RESEND_FROM_EMAIL` (a verified sender email address), and
`PASSWORD_RECOVERY_SECRET` (at least 32 characters, distinct from JWT secrets).
Keep all credentials server-side. Recovery defaults to disabled and does not
prevent startup when these optional credentials are absent.

Resend delivery uses its HTTP API with challenge-specific idempotency keys and
a two-second timeout. A code becomes usable only after Resend accepts the
email; provider acceptance does not guarantee inbox delivery. Failed or timed
out delivery invalidates that code and preserves the generic `202` response.
No real email or database migration was performed during local implementation.

## Walk-in bookings

Create fully paid walk-ins with `POST /api/v1/reservations/walk-ins`.
Require both `reservations:create` and `payments:create` for the staff control.
This route returns a staff reservation with `bookingType: WALK_IN` and
`status: CONFIRMED`; it does not check guests in or register occupants.

Use multipart form data with the following fields:

| Field | Requirement |
| --- | --- |
| `packageId` | Active package UUID; day tours and overnight are supported |
| `startDate` | Today's `YYYY-MM-DD` in Asia/Manila |
| `endDate` | Required for overnight and later than startDate; omit for day tours |
| `guestCount` | Integer from 1 through 1000, subject to package capacity |
| `firstName`, `lastName`, `phone` | Main guest's name and normalized phone |
| `email` | Optional; omission or an empty value means no email |
| `specialRequests` | Optional, at most 2000 characters |
| `selectedExtras` | Optional JSON array of `{extraId, quantity?}`; defaults to `[]` |
| `quotedTotalAmount` | Total from the existing reservation quote, as a decimal string |
| `amount` | Exact full booking total, as a decimal string such as `1200.00` |
| `method` | `CASH`, `BANK_TRANSFER`, `E_WALLET`, `CARD`, or `OTHER` |
| `externalReference` | Required for every non-cash method; optional for cash |
| `idempotencyKey` | UUID retained for retries of the same submission |
| `file` | One optional non-cash screenshot: JPEG, PNG, or WebP, at most 5 MB |

Use the existing public quote route to show package and extras pricing before
collecting payment. Walk-ins always require full payment regardless of online
downpayment settings. Do not send `paymentOption`. Staff verifies online money
received on the spot; neither a screenshot nor a second approval is required.
Cash screenshots are rejected. Screenshots must be included in the original
submission; there is no subsequent evidence replacement or upload action.

The server rechecks current prices and capacity, including payment-request
holds, under inventory locks. Reservation, assigned units, payment, and optional
evidence metadata are persisted together. Handle `409` conflicts by refreshing
the quote/availability and resolving payment with the guest before resubmitting.
Failed creation does not automatically refund externally received money.
A failed upload returns `502`; invalid image content returns `400`.

Keep the same key and identical fields/file when retrying an uncertain request.
A committed retry returns the existing booking, including after midnight.
Changing a submitted field or screenshot requires a new key; do not use a new
key solely because the response was lost. This avoids duplicate bookings and
ledger payments. Validation happens again for a screenshot sent on a retry.

Read optional evidence with
`GET /api/v1/reservations/walk-ins/:id/payment-evidence`, requiring both
`reservations:read` and `payments:read`. The response is
`{evidence: {url, expiresAt}}` or `{evidence: null}`. URLs expire after five
minutes; fetch another URL when necessary. Permanent storage identifiers are
not returned. The evidence remains attached to the historical payment if that
payment is later voided or refunded.

Reservation detail/list responses include `bookingType` with
`ADVANCE_RESERVATION` or `WALK_IN`; staff lists accept the same `bookingType`
filter independently of lifecycle `status`. Existing bookings are classified
as advance reservations. Public submission cannot create walk-ins.

Reservation contact and guest-profile response email fields can now be `null`.
Guest-profile history also includes each reservation's booking type. Walk-ins
without email create distinct profiles rather than merging customers solely by
phone number. Online booking and public reference/email lookup inputs continue
to require email; a walk-in without email cannot use those public lookup or
occupant-registration routes. Staff must manage its guest list.

After creating the walk-in, use the existing staff occupant registration,
assignment/readiness, and check-in routes. Complete occupants, zero balance,
clean and free units, and the saved arrival window still apply. Creation does
not occupy units or bypass early-arrival restrictions. Additional charges and
rentals continue through their existing workflows.

The walk-in migration was applied to the confirmed deployed database on
2026-10-03. Other environments must apply it before releasing the backend.
Coordinate nullable email, booking-type display/filtering, and multipart
submission with the staff frontend. Frontend implementation is separate work.

## Shared payment evidence

Client booking-payment requests, remaining-balance payment submissions, and
optional walk-in screenshots use one `PaymentEvidence` model. Booking requests
and submissions own evidence before approval. Approval links the same evidence
to the recorded payment; rejected, superseded, and reconciliation records retain
their evidence. Walk-in evidence belongs directly to its recorded payment.

Client submission still requires a screenshot and review. Walk-in online
submission requires a reference and optionally accepts a screenshot. Existing
`proof: {url, expiresAt}` and walk-in evidence responses are unchanged. Storage
identifiers and image metadata remain private.

Migration `20261003020000_normalize_payment_evidence` backfills existing balance
submission proofs and removes the duplicated proof fields from both request
tables. Updated backend code reads and writes only the evidence relation. This
migration and backend release require a coordinated write pause; previous
backend versions require the retired columns. The recovery procedure is in
[normalization rollout](./guides/payment-evidence-normalization.md).

The previous walk-in/shared-evidence migrations were applied to the confirmed
deployed database on 2026-10-03. The normalization migration was also applied during the confirmed write pause;
normalized backend deployment confirmation remains pending; those prior migrations retained legacy
proof columns and a compatibility trigger.

Development fixtures cover required client/balance screenshots and optional
walk-in screenshots through the same evidence table. Fake private-proof metadata
intentionally does not upload images to Cloudinary; fixture URLs may not display
an image. These fixtures are development-only.

## Reference-only lookup (2026-10-03)

Public reservation, occupant, and payment-submission lookup endpoints require only `bookingReference`; booking-payment-request lookup requires only `reference`. Email is no longer required for reads. This supersedes the email requirements in older lookup examples. Reference format validation, throttling, generic not-found responses, and short-lived proof links remain enforced. Keep references private: they grant access to the existing public details and proof history. Occupant replacement and payment-proof upload retain their email fields; the SPA supplies the contact email from the reservation lookup response. Checkout still collects contact email. No migration is required. Deploy frontend and backend together; live deployment has not been verified.
