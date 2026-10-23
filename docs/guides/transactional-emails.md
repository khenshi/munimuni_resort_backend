# Guest transactional emails

Guest notification deliveries and booking-management OTPs use the existing
Resend integration with both `html` and `text`. There is one layout with event
copy configurations, rather than separate HTML documents per event.

## Structure and design

- `src/notifications/email/email-layout.ts`: brand settings, escaping, safe
  links, exact decimal money formatting, Philippine time formatting, shared
  HTML and plain-text renderer.
- `src/notifications/email/guest-email.ts`: 29 guest event configurations,
  existing outbox text snapshot contract, snapshot-to-view mapping, and OTP.
- `src/notifications/email/confirmation-details.ts`: minimal confirmation-only
  reservation selection and guest/schedule/accommodation/payment mapping. Values are copied
  into guest deliveries when queued, never into staff inbox messages. Retried
  sends do not re-read current booking or catalog data.
- `notification-publisher.service.ts`: unchanged event/recipient decisions;
  stores a versioned plain-text envelope through `createGuestEmailBody`.
- `notification-worker.service.ts`: includes only the linked event's type and
  title when leasing a delivery, then renders outside the transaction and
  sends both formats. Reviewer emails retain their existing plain-text content.
- `booking-management.service.ts`: uses the same layout's OTP variation while
  retaining challenge generation, expiry, idempotency, timeout, generic
  responses, and activation only after provider acceptance.

The customer frontend's tokens are the basis: cream `#f8f6ed`, sand `#e8d7b7`,
navy `#162033`, ocean `#1470af`, and white. Headings use Georgia/Times; body text
uses Arial/Helvetica. Success uses muted green, review soft amber, action
required warm amber, corrections/cancellations muted red, and information teal.
Every color has a written status label. The 600px table layout becomes fluid
on small screens; primary buttons have approximately 50px touch height.
Inline styles carry the layout; media queries reduce padding and heading size.
MSO conditional tables constrain classic Outlook's desktop layout. Soft corners
are optional decoration. No JavaScript, external fonts, CSS frameworks, or
required scenic imagery are used in delivered emails.

The header pairs the official 56px logo with "Muni-Muni Beach Resort", set in
one consistent 24px Georgia/Times font with a 30px line height. The live text
remains readable with images blocked. The logo URL in `EMAIL_BRAND.logoUrl`
is the existing public PNG from the booking site's deployed bundle; HTTP 200,
`image/png`, and an exact SHA-256 match with `src/assets/logo.png` were verified.
Keep this asset available when updating the booking frontend, or update the
URL if its filename changes. No scenic image is required to understand an email.

Brand links are maintained in `EMAIL_BRAND`. The booking URL is the existing
`https://munimuni-resort.vercel.app/manage-booking` route (HTTP 200 checked during
implementation). Buttons include a valid saved MUNI or PAYREQ reference in a
`#reference=` fragment. The booking frontend prefills the field, removes the
fragment using history replacement, and waits for View status before lookup.
Missing/unsupported references retain the manual-entry link. HTML and text use
the same link. No reference, email, or token is added to a query string;
fragments are not sent to HTTP servers or Referer headers. Keep email links
private. Deploy the booking frontend before the backend change; previously
sent links retain their previous behavior. Labels for rentals use "View stay details": rental questions are
directed to the resort rather than implying a public rental-management page.
The support email was confirmed by the owner for transactional emails:
`munimuni.resort@gmail.com`. No placeholder phone number is copied.
Mailbox delivery/ownership is not independently verified by these checks.

## Data contract

| Field                               | Classification                                 | Source and display                                                                                                                                            |
| ----------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subject                             | Required                                       | Existing snapshotted delivery subject; unchanged on send                                                                                                      |
| Event type/title                    | Required                                       | Linked immutable notification event; selects presentation only                                                                                                |
| Event message                       | Required                                       | Existing guest-safe delivery body; freeform change messages are escaped and retained                                                                          |
| Notification time                   | Required source, optional display if malformed | Existing footer timestamp or delivery creation time; `Asia/Manila`, explicitly labelled Philippine time                                                       |
| Booking/request reference           | Optional parsed field                          | Existing publisher-generated reference prefix; never inferred from database IDs                                                                               |
| Booking status                      | Event-specific                                 | Only the publisher's explicit `Booking status` snapshot; never inferred from proof/payment approval                                                           |
| Review/request/rental status        | Event-specific                                 | Existing explicit text label; displayed separately from booking status                                                                                        |
| Payment/refund reference and amount | Event-specific                                 | Existing ledger-derived body suffix; canonical decimal string grouped as `PHP 1,250.50` without float conversion                                              |
| Additional booking charge           | Event-specific                                 | Existing charge-derived body suffix                                                                                                                           |
| Rental reference                    | Event-specific                                 | Existing rental-derived body suffix; rental amount/due time are not snapshotted and are omitted                                                               |
| Guest name and dates                | Confirmation only (V3)                         | Snapshotted reservation contact first/last name and saved stay dates; overnight check-in/check-out dates or one day-tour visit date, formatted in Asia/Manila |
| Package and accommodation           | Confirmation only (V3)                         | Saved package name, saved accommodation type names/quantities, and assigned unit names/codes at enqueue time                                                  |
| Guest count and saved visit times   | Confirmation only (V4)                         | Saved reservation count and HH:mm schedule; combined with name/dates, day tours show visit hours rather than an overnight checkout                            |
| Recorded payment and balance due    | Confirmation only (V4)                         | Existing decimal payment-summary calculation, including voids, refunds, charges, adjustments and settlements; fixed at enqueue, never re-read at send         |
| Other unrequested personal fields   | Unavailable in delivery snapshot               | Omitted; no extra data fetched during delivery                                                                                                                |
| CTA/support contact                 | Configured                                     | Verified route and current frontend support email; never taken from guest text                                                                                |
| OTP and expiry                      | Security-specific                              | Existing six-digit challenge (including leading zeros) and existing ten-minute lifetime; no booking/financial details                                         |

The mapper recognizes only the publisher's narrow generated grammar, not
arbitrary prose. Unrecognized/legacy text is displayed intact. Empty optional
sections disappear. HTML escaping covers dynamic titles, messages, details,
subjects, previews, codes and link attributes. Guest text is never interpreted
as HTML or turned into links. Only HTTPS URLs without embedded credentials
can become CTA links. Private notes, proof URLs, raw transfer credentials,
review reasons and audit payloads never enter the template input.

## Event mapping

All event-specific headlines, preview text, badges, next steps and CTA labels
are in `GUEST_EMAIL_COPY`. Existing email subjects are deliberately retained.

| Event keys                                                                                                     | Treatment                                                                                                                |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `BOOKING_CONFIRMED`                                                                                            | Confirmation; V4 includes recorded payment and balance at confirmation, separate from booking state                      |
| `BOOKING_STATUS_CHANGED`, `BOOKING_CANCELLED`                                                                  | Explicit saved booking state; cancellation never implies an automatic refund                                             |
| `BOOKING_ACCOMMODATION_CHANGED`, `BOOKING_OCCUPANTS_CHANGED`                                                   | Informational update with review action                                                                                  |
| `CHECK_IN_RECORDED`, `CHECK_OUT_RECORDED`                                                                      | Welcome / thank-you correspondence                                                                                       |
| `BOOKING_CHARGE_ADDED`                                                                                         | Action required; amount if present                                                                                       |
| `PAYMENT_RECORDED`, `PAYMENT_VOIDED`                                                                           | Recorded versus voided entry; no fully-paid claim                                                                        |
| `REFUND_RECORDED`, `REFUND_VOIDED`                                                                             | Refund entry versus correction; recorded does not prove funds reached the guest                                          |
| `PAYMENT_PROOF_SUBMITTED`, `PAYMENT_PROOF_APPROVED`, `PAYMENT_PROOF_REJECTED`                                  | Review, authoritative approval, or rejection; review state stays separate from booking state                             |
| `BOOKING_REQUEST_SUBMITTED`, `BOOKING_REQUEST_REJECTED`                                                        | Request review/rejection; submission never confirms booking or payment                                                   |
| `RENTAL_PAYMENT_RECEIVED`, `RENTAL_EXTENDED`                                                                   | Prepaid issuance/extension; booking ledger remains separate                                                              |
| `RENTAL_PAYMENT_RECORDED`, `RENTAL_PAYMENT_VOIDED`, `RENTAL_CHARGE_ADDED`                                      | Rental entry/correction/charge; no invented rental amounts or public rental route                                        |
| `BOOKING_CHANGE_SUBMITTED`, `BOOKING_CHANGE_WITHDRAWN`, `BOOKING_CHANGE_REJECTED`, `BOOKING_CHANGE_SUPERSEDED` | Request lifecycle; proposed changes do not imply an applied amendment                                                    |
| `BOOKING_AMENDED`, `BOOKING_REVISION_HOLD`, `BOOKING_REVISION_RESOLVED`                                        | Applied amendment or follow-up; guest-safe saved message retained                                                        |
| Booking-management OTP                                                                                         | Prominent code, ten-minute expiry and no-sharing guidance; code excluded from preview text, no financial sections or CTA |

`BOOKING_REQUEST_APPROVED`, `BOOKING_REQUEST_ACCOMMODATION_CHANGED`, assignment
alerts, housekeeping, and roster events remain excluded from guest delivery.
Approval continues to produce the existing booking-confirmation email through
its existing trigger. Password recovery for staff is a separate existing path
and is outside this guest-email change.

## Delivery guarantees

No schema/migration, environment, secret, sender identity, payment rule,
deployment, recipient, or event-trigger change is required. Approval and staff
checkout now enqueue the existing confirmation after the initial payment is
saved in the same transaction, so its snapshot includes that payment. Walk-in
confirmation already follows payment recording and is unchanged. The 2,000-character stored
body retains the previous message/footer format with a readable version header.
Expanded HTML/text are
generated only at send time and are not stored in that column. Older unversioned
queued messages retain their exact plain-text-only provider payload, including
retries already attempted before deployment. New versioned snapshots receive
the design; accepted messages are not resent. New old-contact guest fan-out also receives the design, while
reviewer permission checks and their original content remain unchanged.

Leasing, `FOR UPDATE SKIP LOCKED`, six-attempt budget, 23-hour cutoff, provider
idempotency key, timeouts, backoff, Retry-After and failure logging are unchanged.
Rendering uses saved values, not the current booking or wall clock. The readable
`Muni-Muni Resort` header selects V1 and keeps the original manual-entry links;
new `Muni-Muni Beach Resort` V2 snapshots enable reference-prefilled links.
New confirmation-only V3 snapshots add a `Booking confirmation` header line
and a readable Booking details section. V1/V2 queued bodies retain their prior
content. Names and accommodation values are normalized and escaped. Unusually
long room lists end with "See booking details for more." within the existing
2,000-character body limit. Day tours use a visit date; empty accommodations
are omitted.
New V4 confirmations use a distinct `Booking confirmation and visit guide`
header. Guest count shares the name row, saved times share the date rows, and
duplicate status/timestamp/package rows are omitted from this presentation.
New confirmation snapshots omit the "(Philippine time)" suffix (times still
use the saved Manila schedule), and accommodation shows type/quantity only,
without assigned unit names/codes. Previously queued snapshots are not rewritten.
Recorded payment and balance are budgeted before long room lists. The short
"Before your visit" section links the existing customer `/policies` page and
Google Maps location from the customer contact page, with the resort address.
It reminds guests about any remaining balance before check-in; the support
footer directs change/cancellation requests to staff before check-in, subject
to approval and policies. No unapproved ID, refund or fee promises are added.
V1/V2/V3 snapshots keep their previous presentation; only new V4 confirmations
receive the visit guide and additional snapshot fields.
Keep versioned presentation stable for pending retries; future revisions must use a distinct marker and preserve
the previous renderer until its retry window closes. This also allows an older
worker during rollout to send a complete text fallback.
For a rolling deployment, retire old worker processes before new publishers
enqueue messages for a new version, so an old worker cannot first-attempt a new delivery
with a different provider payload. No rollout commands are run by this change.
Provider acceptance still does not prove inbox delivery. The API accepts both
formats as documented in [Resend's send-email reference](https://resend.com/docs/api-reference/emails/send-email).

## Local previews and verification

Run `npm.cmd run email:preview`, then open `.tmp/email-previews/index.html`.
The gallery contains 32 examples: all 29 guest events, OTP, a sparse snapshot, and a
long-reference/multiline example. Each has desktop (660px viewport/600px email)
and mobile (375px viewport) iframe views plus standalone HTML and plain text.
The preview generator embeds `scripts/assets/email-logo.png` so the logo works
offline and inside local gallery frames. Delivered emails still use the public
HTTPS logo URL; preview image success does not verify that hosted asset.
Generated files are ignored by Git. `node scripts/preview-emails.mjs` rerenders
without rebuilding when the current build is available.

The script never loads `.env`, initializes Nest/Prisma, or contacts Resend. It
uses fixed fake references, money and timestamps. No real guest emails are sent.
The paired booking frontend's `npm.cmd run test:email-link` builds the SPA and
runs six isolated Chrome scenarios against a local preview, with API requests
intercepted. It verifies booking/request prefills, address-bar cleanup, no
automatic lookup, explicit View status, and invalid/duplicate fragments.
Render tests cover every variant, missing data, escaping, unsafe links, legacy
messages, exact money, Manila time, OTP, and payment-state distinctions. Worker
tests verify the HTML/text payload and unchanged sender/idempotency/retries/
reviewer handling. The OTP service test verifies matching code in both formats.

The V4 confirmation fixture was checked locally in headless Chrome at 660px,
375px and 320px, with screenshots and no horizontal overflow. This is local
browser evidence, not inbox-client proof. Gmail,
classic/new Outlook, Apple Mail, mobile, dark mode, zoom and screen-reader
behavior need client checks before claiming full compatibility; no provider
or real inbox tests were performed.
