# Frontend Integration Guide — Revenue, Guest Fees, Notifications and Bookings

This guide covers staff notifications, guest transactional email, staff password
recovery, walk-in bookings, shared payment evidence, and public reference-only lookup. Swagger at
`<backend-base-url>/api/v1/docs` defines the generated request and response
schemas; this guide describes the workflow rules the frontend must preserve.

Use the configured backend base URL and API prefix (`/api/v1` by default). Dates
use `YYYY-MM-DD`, and clock values use `HH:mm` in `Asia/Manila`. Send only
fields documented by Swagger, and handle validation, authentication,
permission, conflict, and throttling responses explicitly.

## Revenue and completed sales

All report routes require authenticated `revenue:read`. The built-in Finance role
has only that feature permission; Admin and Superadmin also receive it. This does
not grant payment details, proof access, recording, refunding, or fee waivers.

| Route                       | Response                                                                      |
| --------------------------- | ----------------------------------------------------------------------------- |
| `GET /revenue/summary`      | Period `totals`, `bySource`, `byMethod`, and independent `cumulative` figures |
| `GET /revenue/trends`       | Zero-filled daily or monthly cash movements                                   |
| `GET /revenue/transactions` | Paginated payment/refund history, including voids by default                  |
| `GET /revenue/sales`        | Fixed booking/rental/completed sales and separate retained cancellation fees  |

Cash filters: inclusive Manila `from` and `to` together, or neither (current month
through today), maximum 366 days; `source=ALL|BOOKING|EQUIPMENT_RENTAL`, optional
`method=CASH|BANK_TRANSFER|E_WALLET|CARD|OTHER`. Trends add `groupBy=DAY|MONTH`
(default DAY). Transactions add `direction=ALL|IN|OUT`, `status=ALL|ACTIVE|VOIDED`
(default ALL), `page` (default 1) and `limit` (default 20, max 100). Sales accepts
only the same date pair. All money is a PHP decimal string with two places.
Responses echo dates, timezone and generation time. Transactions sort by movement
time descending, direction ascending, then ID ascending. Each response uses a
consistent database read snapshot; different requests remain live reads.

`moneyReceived` uses recorded payment dates, `refundsPaid` uses completed payout
dates, and `netRevenue` is their difference, which can be negative. Approved
proofs count once at their saved payment date; pending proofs and unpaid charges
count zero. Rentals use canonical payments once. Voids restate original periods;
voided history keeps original dates/amounts, has `includedInTotals=false`, and is
not another cash movement. Refund method filters use the payout method.

`cumulative.netCollectedToDate` includes all active recorded receipts less paid
refunds through `cumulative.asOf`, independent of period/source/method filters.
`outstandingAgreedRefunds` is promised but unpaid money, not a cash deduction.
Possible future refunds do not reduce cash yet. This excludes expenses, transfers,
opening balances and unrecorded movements, so it is not a reconciled bank balance.

Sales are recognized at server checkout, using final charges saved independently
of later ledger voids. Rentals are recognized at their linked stay's checkout.
Retained cancellation fees are reported separately at settlement approval and
are never another receipt. `legacyCompletedStaysWithoutSnapshot` counts older
completed bookings excluded from sales because their historical completion value
cannot safely be inferred from today's ledger. Surface this limitation when nonzero.
A `503` on reports indicates incomplete rental ledger backfill requiring staff
rollout investigation. Do not display incomplete money totals as zero.

## Guest fee policy and settlement

Settings now expose editable `bookingChangeFee` and `bookingCancellationFee` as
nonnegative fixed PHP decimal strings. Both default to `"0.00"`. Updating them
requires existing `settings:update`. The guest fee-policy route exposes only
these rates, currency and `approvalRequired=true` after booking-management access.
The existing booking-change feature flag still controls the workflow.

Each new preview includes `feeQuote`: `version`, `configuredFee`, `appliedFee`,
`refundableBeforeFee`, `revisedCharges`, `revisedPayable`, `netRefund`, `balanceDue`,
and `availablePayments`. Use server values, never calculate authoritative amounts
in the frontend. Cancellation deducts a capped fee from the refundable amount;
zero refund is possible and there is no cancellation fee debt. Every approved
guest amendment adds its fixed fee to revised charges, even for a cheaper or
unchanged booking. This can reduce a refund or create a balance due.

Submission requires `acknowledgeFees: true` and a valid, unexpired preview token.
The accepted policy/financial outcome is saved with the request. No fee is assessed
until approval; rejection, withdrawal and supersession do not charge anything.
Later settings edits do not change submitted quotes. Expired previews require a
new preview and acknowledgement. Changed payments, obligations or booking details
cause `409` instead of silently changing the accepted amounts; withdraw/reject the
stale request and submit a freshly acknowledged quote.

For new quoted approvals, send `agreedRefundAmount` equal to `feeQuote.netRefund`.
Staff cannot retain additional undisclosed money. Full waiver additionally sends
`waiveFee: true` and a nonempty `waiverReason`; it requires both request review and
`booking-fees:waive` (Admin/Superadmin defaults). With a waiver, the refund equals
`refundableBeforeFee`; amendment balance is calculated without the quoted fee.
The waiver reason is private. Guest history shows the original quote and the
settlement's `configuredFee`, `appliedFee` and `waivedFee`. A change fee is an
assessed charge, not already retained money: its settlement `retainedFee` is zero.
Cancellation `retainedFee` is the actual amount kept. Legacy requests without a
quote retain their original agreed-refund workflow and gain no settings-based fee.

Direct staff changes/cancellations use zero-fee previews and require the quoted
net refund. Approving a guest request still applies the guest fee. Fee assessments
and settlement promises create no cash movement. Staff pays refunds externally
first, then records the completed payout with the existing settlement-linked
refund endpoint. Additional balances use existing payment routes.

Checkout now requires agreed refund obligations to be paid (`REFUND_PAYOUT_DUE`
in readiness when outstanding). New refund records are blocked after checkout;
replaying a previously recorded refund remains idempotent. Correction voids of
booking payments/refunds and rental payments remain available after checkout,
with their existing permissions and audit. They do not reopen the stay or change
saved sales. Do not use refund voiding to promise a new post-checkout payout.

## Guest booking management and staff amendments

This backend milestone adds verified guest requests and authorized staff changes;
frontend implementation is separate. All routes below use `/api/v1`. Recovery
OTP credentials and booking-management credentials are separate.

### Guest flow

1. Collect the booking reference and its **current contact email**. `POST
/public/booking-management/otp` accepts `{bookingReference, email}` and returns
   a generic `202` confirmation even for unknown, limited or undeliverable bookings.
2. `POST /public/booking-management/otp/verify` accepts the same fields plus a
   six-digit **string** `otp`. It returns `{managementToken, expiresAt}`. Keep this
   token in memory and send `Authorization: Bearer <managementToken>` on the
   remaining guest routes. Do not persist it in browser storage or URLs.
3. First read `GET /public/booking-management/fee-policy` with the management token.
   Show its fixed PHP change and cancellation rates before the guest chooses an action.
   Then `POST /public/booking-management/preview` accepts `{kind, details?}`. For
   `CANCELLATION`, omit details. For `AMENDMENT`, send the complete proposed
   package, dates, guest count, first/last name, email, phone, special requests
   and selected extras. Swagger defines exact fields and extra quantities.
4. Display the server's `proposal`, `feeQuote`, `balanceDue`, `maximumRefund`, booking version
   and preview expiry. `maximumRefund` is now the net refund after the quoted fee.
   Obtain an explicit confirmation of these amounts; never preselect or infer acknowledgement. Submit `POST /public/booking-management/requests` with
   `{previewToken, acknowledgeFees: true, reason, idempotencyKey}`. Use a fresh UUID for each intended
   submission and retain it during retries.
5. Show `GET /public/booking-management/requests?page=1&limit=20` history.
   `POST /public/booking-management/requests/:id/withdraw` withdraws a pending
   guest request. History contains guest-safe messages and settlement amounts,
   never internal staff reasons or private evidence.

OTP expiry is ten minutes; resend cooldown is 60 seconds, with five sends and
five incorrect attempts per hour. Resending preserves failure limits. A successful
verification consumes the code; management tokens last 15 minutes. Contact-email
changes and cancellation revoke management access. Request a new OTP after expiry
or contact changes. Codes are activated only after Resend acceptance.

One unresolved request or revision hold is allowed per booking. States are
`PENDING`, `AWAITING_CONTACT`, `APPROVED`, `REJECTED`, `WITHDRAWN`, and
`SUPERSEDED`. Pending requests preserve the effective booking and inventory.
Previews reserve nothing. Requests are only applicable before check-in.

### Staff review and direct actions

| Route                                                              | Permission                                                       |
| ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `GET /booking-change-requests`, `GET /booking-change-requests/:id` | `reservations:review_requests`                                   |
| `POST /booking-change-requests/:id/approve`, `POST .../:id/reject` | `reservations:review_requests`                                   |
| `POST /reservations/:id/change-preview`                            | `reservations:amend` or `reservations:cancel`, according to kind |
| `POST /reservations/:id/amend`                                     | `reservations:amend`                                             |
| `POST /reservations/:id/cancel`                                    | `reservations:cancel`                                            |
| `POST /reservations/:id/revision-hold`                             | `reservations:amend`                                             |
| `POST /reservations/:id/revision-hold/:changeId/dismiss`           | `reservations:amend`                                             |
| `GET /reservations/:id/revisions`                                  | `reservations:amend`                                             |

Approval accepts `{internalReason, guestMessage, agreedRefundAmount,
idempotencyKey}`. Direct amendment/cancellation additionally requires a staff
`previewToken`. Refund amounts are decimal strings, including `"0.00"` when
nothing is agreed. Rejection and hold dismissal require both reasons/messages;
creating a hold also requires an idempotency UUID. Keep internal reasons separate
from guest-visible copy. Reusing an idempotency key with changed content fails.

Admin and Superadmin receive the new permissions through migration and seeds.
Refund recording still requires `payments:refund`. The existing status endpoint
cannot bypass the cancellation service: cancellation requires its nested
cancellation decision, preview and cancel permission in addition to its existing
update permission. Prefer the dedicated cancellation endpoint.

`AWAITING_CONTACT` is a separate revision flag, preserving the booking's status,
details and inventory. Read `changeStatus` on booking details. Stay readiness
reports `BOOKING_REQUEST_PENDING` or `AWAITING_CONTACT`; both block check-in.
Direct staff amendments/cancellations supersede outstanding cases atomically;
dismissing a hold preserves the booking. Staff decisions and revisions are saved
with actor, reason and before/after history.

Unchanged packages/extras retain saved rates. Newly selected packages/extras use
rates frozen at preview creation; approval honors that proposal. Saved schedules
remain unless the package or arrival-related extras change. Approval rechecks
catalog eligibility, occupants and inventory while excluding the booking's own
assignments. It never deletes registered occupants. Correct occupants before
reducing guest count below their count. Stale versions or unavailable inventory
return `409`; obtain a fresh preview rather than silently editing a proposal.
More expensive amendments take effect immediately, retain revised inventory and
create a balance due that blocks check-in. Revised bookings use full settlement
and clear legacy deposit deadlines; no automatic payment or refund is initiated.

### Settlement and manual refunds

Reviewers record the externally agreed refund amount and reason. Cancellation
cannot refund more than net payments; amendments cannot refund more than excess
payments after revised charges and outstanding promises. The remainder becomes
an explicit retained cancellation/change fee. Append-only adjustments remove a
cancelled booking's original obligation without changing historical payments.

Request details include `settlement` with `id`, `agreedAmount`, `retainedFee`,
`refundedAmount` and `remainingAmount`. Payment history exposes
`refundSettlements` and `financialAdjustmentsTotal`, including for Finance users
without request-review access. An approved settlement is an obligation, not a
paid refund. Use server balances: outstanding refund promises are excluded from
money available to settle booking charges.

`POST /payments/:id/refunds` accepts `settlementId` along with the existing
amount, method, reason and optional idempotency key. Once a booking has a settlement, link every payout to its originating payment
and settlement, including after an agreement has been fully paid. Multiple
partial payouts across payments are allowed within both remaining limits. Every
non-cash method requires `externalReference`; cash records staff-attested
in-person payment. Agreement and actual money transfer occur externally.

JSON works without evidence. Optional multipart `file` accepts JPEG/PNG/WebP up
to 5 MB and requires an idempotency key; other fields retain their Swagger names.
Screenshots are private. Authorized payment readers use
`GET /payment-refunds/:id/evidence` for `{url, expiresAt}` valid for five minutes.
Do not cache or expose that link publicly. Refund responses expose `hasEvidence`.
Voiding a linked refund restores the outstanding obligation; ledger history is
preserved. Payment voiding cannot bypass an outstanding refund promise.

### Notifications, errors and rollout

Guest submissions notify the inbox and email of active users with
`reservations:review_requests`. Queued reviewer emails recheck active account,
current address and permission before delivery; revoked recipients are suppressed.
Guests receive submission, withdrawal, approval, rejection, supersession, direct
change, cancellation and refund/correction emails. Contact-email changes notify
both previous and new addresses. Internal reasons and evidence stay private.
Outbox recipient fan-out preserves per-recipient provider idempotency and retries.

Handle `400` validation/invalid OTP, `401` management-token expiry or revocation,
`403` staff permission denial, `404` missing/inaccessible resources, `409` stale
versions, open cases, inventory or settlement conflicts, `429` IP throttling,
and `503` feature disabled. Preserve a retry's payload and idempotency key.

Apply `20261004000000_booking_changes` **before deploying this backend**, even
with the feature disabled: existing booking/payment selectors use its tables.
It backfills initial revisions, preserves existing outbox deliveries, and grants
review/amend/cancel to Admin/Superadmin. `BOOKING_CHANGES_ENABLED=false` is the
default. Enabling requires `BOOKING_MANAGEMENT_SECRET` (at least 32 characters,
distinct from JWT and recovery secrets), valid Resend credentials/sender,
`NOTIFICATIONS_ENABLED=true` and `NOTIFICATION_EMAIL_ENABLED=true`. Enable the
notification worker before rollout. Validate migrations and competing operations
on an explicitly approved disposable database, then verify live delivery with a
verified sender. No migration or live provider check was run for this milestone.

## Guest and staff notifications

Guests receive transactional emails through Resend at the booking/request contact
email. Staff receive an in-app inbox. Guest booking amendment/cancellation submissions also email active request reviewers. Guests continue booking without
accounts; walk-ins without an email remain valid and receive no email.

| Event group                                     | Guest emails                                                                  | Staff inbox recipients                                                                |
| ----------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Booking requests                                | Received/pending review, reconciliation required, rejected                    | Active users with `payments:review`                                                   |
| Confirmed bookings, cancellation and expiration | Confirmation and status updates                                               | Active users with `reservations:read`                                                 |
| Check-in and checkout                           | Recorded arrival/departure                                                    | Active users with `reservations:read`                                                 |
| Booking changes                                 | Accommodation, occupant, payment-deadline and added-charge changes            | Relevant reservation/payment permission holders                                       |
| Payments                                        | Recorded/voided payments, proof decisions, refunds and refund corrections     | Active payment readers or reviewers, according to the event                           |
| Rental payments                                 | Prepaid issuance/extension, recorded/voided payments and added rental charges | Active users with `rentals:read`                                                      |
| Housekeeping assignment                         | None                                                                          | New assignee and previous assignee when reassigned/cleared                            |
| Published duties and schedules                  | None                                                                          | Affected linked staff accounts, including changed shifts, day offs and removed duties |
| Duties released for approved leave              | None                                                                          | The affected linked staff account                                                     |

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

| Route under `/api/v1`                                | Success                    |
| ---------------------------------------------------- | -------------------------- |
| `GET /notifications?page=1&limit=20&unreadOnly=true` | `200` `{data, pagination}` |
| `GET /notifications/unread-count`                    | `200` `{unreadCount}`      |
| `PATCH /notifications/:id/read`                      | `204`                      |
| `PATCH /notifications/read-all`                      | `204`                      |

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
`BOOKING_CHANGE` opens the booking change review/detail screen. `RESERVATION` opens booking details, `BOOKING_PAYMENT_REQUEST` and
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
default to false. Enabling the worker requires both other flags. Staff email is limited to guest booking-management submissions when that feature is enabled. Events that occur while capture or email is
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

| Route under `/api/v1/auth`        | Body                        | Success                              |
| --------------------------------- | --------------------------- | ------------------------------------ |
| `POST /forgot-password`           | `{email}`                   | `202` with `{message}`               |
| `POST /verify-password-reset-otp` | `{email, otp}`              | `200` with `{resetToken, expiresAt}` |
| `POST /reset-password`            | `{resetToken, newPassword}` | `204`; refresh cookie cleared        |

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

| Field                            | Requirement                                                         |
| -------------------------------- | ------------------------------------------------------------------- |
| `packageId`                      | Active package UUID; day tours and overnight are supported          |
| `startDate`                      | Today's `YYYY-MM-DD` in Asia/Manila                                 |
| `endDate`                        | Required for overnight and later than startDate; omit for day tours |
| `guestCount`                     | Integer from 1 through 1000, subject to package capacity            |
| `firstName`, `lastName`, `phone` | Main guest's name and normalized phone                              |
| `email`                          | Optional; omission or an empty value means no email                 |
| `specialRequests`                | Optional, at most 2000 characters                                   |
| `selectedExtras`                 | Optional JSON array of `{extraId, quantity?}`; defaults to `[]`     |
| `quotedTotalAmount`              | Total from the existing reservation quote, as a decimal string      |
| `amount`                         | Exact full booking total, as a decimal string such as `1200.00`     |
| `method`                         | `CASH`, `BANK_TRANSFER`, `E_WALLET`, `CARD`, or `OTHER`             |
| `externalReference`              | Required for every non-cash method; optional for cash               |
| `idempotencyKey`                 | UUID retained for retries of the same submission                    |
| `file`                           | One optional non-cash screenshot: JPEG, PNG, or WebP, at most 5 MB  |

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


## Public catalog freshness

The backend can cache public package lists/details, accommodation types and
booking extras in Redis. Successful related staff edits invalidate these
responses after commit; missed invalidation can leave browsing data stale for
up to 60 seconds. API routes, query parameters, decimal-string money and
response schemas are unchanged. Package details also refresh after related
accommodation/gallery edits, and accommodation counts refresh after physical
unit lifecycle changes.

Catalog prices and active-unit counts describe browsing choices. Continue to
use the existing quote/submission flows for authoritative price, eligibility
and availability; cached catalogs do not reserve inventory. Redis outages fall
back to PostgreSQL. No cache-control/CDN integration or frontend cache layer
was added. Existing permission guards, serialization and throttling still run.
See [cache operations and configuration](./guides/catalog-cache.md).
