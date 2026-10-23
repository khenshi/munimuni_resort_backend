# Guest transactional email implementation — 2026-10-23

Implemented locally: one branded, table-based HTML/plain-text renderer, copy
for all 29 existing guest notification events, a focused booking-management
OTP variation, and a local preview gallery. The existing publisher text
snapshot data, subjects, recipient decisions, outbox/retry/idempotency behavior,
security checks, and business transitions remain intact. No schema,
environment, secrets, live database, deployments, or real email sends changed.

The [email guide](../../guides/transactional-emails.md) documents design tokens,
data availability, event mappings, components, previews, and limitations.

Local verification:

- Full Jest unit suite: 77 suites, 832 tests passed; the final publisher fan-out assertions also passed in a focused 14-test run.
- Production build and preview generation passed; 32 fixtures generated.
- Repository ESLint passed.
- Text/button/status color pairs checked at 5.29:1 or better contrast; `git diff --check` passed.
- Broad `tsc --noEmit` reports existing errors in untouched accommodation,
  equipment/rental, guest, reservation, and Swagger/HRIS test files. The
  production build excludes those test fixtures; the new email code compiles.
- No browser surface was connected, so desktop/mobile gallery views were
  generated but not visually inspected. Actual Gmail/Outlook/Apple Mail,
  provider delivery and inbox receipt remain unverified.

No rollout was performed. Existing notification flags and Resend sender/API
configuration are still required at runtime.

## Email reference prefill follow-up

New V2 snapshots use `#reference=` links for valid saved MUNI/PAYREQ references.
The paired booking page fills the reference field, removes the fragment, and
waits for View status before lookup. V1 queued emails keep their previous
manual-entry links and unversioned retries retain their exact text payload.
No email addresses or tokens are added to links; no query-string reference,
API change, database migration, or deployment was introduced.

Verification at the prefill milestone: 89 notification tests, both builds,
frontend typecheck and 57 frontend tests passed. Six desktop/mobile browser
scenarios passed with intercepted reads. The frontend aggregate check remains
blocked by formatting in unchanged files and unrelated application/skill lint
errors. Production click-through and actual inbox delivery remain unverified.

## Confirmation details follow-up

New confirmation-only V3 deliveries snapshot the reservation contact name,
stay dates, package, saved accommodation type/quantity, and assigned unit names
and codes. Day tours use a single visit date. These fields are selected only
when a guest confirmation email is enabled and addressed. They do not enter
staff inbox events or other notification types. Values remain fixed for retries;
V1/V2 queued emails are not enriched retroactively. Long accommodation lists
use an explicit continuation notice within the existing 2,000-character body.
No schema or migration change is required.

Verification: 77 unit suites / 844 tests, notification lint, diff checks and the production build passed.
The preview generator includes guest/date/accommodation rows in the booking
confirmation example. Real inbox delivery and deployed verification remain
outside this local change.

## Compact visit guide follow-up

New V4 confirmations combine the guest name/count and saved dates/times, show
accommodation (or package), and include recorded payment and outstanding balance
using the existing decimal ledger calculation. Duplicate booking-status,
notification-time and package rows are omitted from the compact presentation.
Day tours show one visit date with saved visit hours. A short "Before your
visit" section links directions and the existing resort policies page; the
support footer covers changes/cancellations without promising approval/refunds.

Approval and staff-checkout completion now enqueue the same confirmation event
after their initial payment is created in the same transaction. Payment rules,
recipient selection, confirmation deduplication and replay handling are unchanged.
The additional fields are snapshotted at enqueue; V1/V2/V3 queued content retains
its prior presentation. Long room lists cannot displace schedule/payment rows.
No schema, migration, live database, deployment or real email send was involved.

Verification: 77 unit suites / 851 tests, repository ESLint, the production build,
32 generated previews and diff checks passed. Headless Chrome screenshots were
inspected at desktop and mobile sizes; overflow checks passed at 660px, 375px
and 320px. Actual email-client rendering and inbox delivery remain unverified.

## Confirmation wording simplification

New confirmation snapshots omit "(Philippine time)" from booked dates/times
and show accommodation type/quantity without assigned unit names/codes.
Saved operating times and all other booking/payment details remain unchanged;
already queued snapshots and other email types are not rewritten.
Verification: 80 focused email/publisher tests and production build/32 previews
passed. No migration, deployment or email send was performed.
