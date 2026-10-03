# Milestone 23: Walk-in bookings

Implemented on 2026-10-03. Backend implementation and local verification are
complete; migration execution, live database checks, frontend work, and
deployment remain pending. Current rollout state is in `../current.md`.

## Approved behavior

- Staff creates today-only walk-ins for day tours or overnight packages, with
  full payment of the server-priced booking and extras.
- Cash needs no reference or screenshot. Every non-cash method requires a
  transaction reference; one private screenshot is optional at submission.
- Staff verifies payment on the spot. Creation immediately confirms the
  reservation without a proof-review workflow or check-in action.
- Guest-list completion, saved Manila times, cleanliness, and physical
  occupancy checks remain part of the separate check-in operation.
- Name and phone are required. Email is optional for walk-ins; public online
  creation and reference/email lookup still require it.

## Implementation

`POST /api/v1/reservations/walk-ins` requires both `reservations:create` and
`payments:create` and accepts multipart fields documented by Swagger and the
frontend integration guide. The existing authoritative package/pricing and
inventory locks are reused. The existing confirmation service assigns missing
units against scheduled reservations and payment-request holds. Reservation,
unit assignments, full initial payment, audit entries, and optional evidence
metadata commit in one transaction.

A required idempotency key and fingerprint cover booking, payment, and file
content. Replay returns the existing booking; mismatched reuse is rejected.
Concurrent retries recheck the key under an advisory lock and clean up losing
uploads. Failed persistence is reconciled before cleanup, preserving evidence
if the database committed but its response was lost. If reconciliation itself
fails, the upload is retained and a sanitized recovery error is logged.

Optional screenshots use the existing image validator and authenticated media
storage. Evidence is related directly to the payment and is retained through
void/refund history. `GET /api/v1/reservations/walk-ins/:id/payment-evidence`
requires both reservation and payment read permissions and returns a five-minute
private URL or `evidence: null`. No permanent media identifiers are returned.

Reservation responses and staff list filters include `bookingType` with
`ADVANCE_RESERVATION` and `WALK_IN`; lifecycle status remains independent. Guest
history includes booking type. Nullable guest and reservation contact email are
aligned across response schemas. Without email, a new guest profile is created
rather than merging by phone alone.

Migration `20261003000000_walk_in_bookings` adds booking type, makes the two email
columns nullable, and creates one-to-one payment evidence metadata. Existing
bookings default to `ADVANCE_RESERVATION`. No dependencies were added.

## Verification and limits

- Lint, build, and Prisma schema validation passed.
- 513 unit tests across 57 suites passed.
- 168 HTTP E2E tests across 28 suites passed. Supertest required execution
  outside the sandbox to bind local test servers.
- Tests cover permissions, multipart validation, cash/non-cash payment,
  optional screenshots/email, full-payment and price checks, Manila dates,
  rollback cleanup, retry conflicts, concurrent-winner replay, lost-response
  evidence preservation, private URL responses, and separate check-in.
- HTTP tests mock persistence/media-facing services. No live PostgreSQL
  concurrency, migration execution, or Cloudinary upload was performed.
- No configured resort database was changed. No commit, push, or deployment
  was performed.

## Rollout

Coordinate staff frontend multipart submission, booking-type display/filtering,
and nullable email handling. Apply the prepared migration before releasing the
backend. Verify actual database locking, simultaneous walk-in/online capacity
claims, rollback, and media access against an explicitly approved test database
and provider setup before production rollout.
