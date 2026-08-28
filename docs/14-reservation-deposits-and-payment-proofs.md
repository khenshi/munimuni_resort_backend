# Reservation Deposits and Payment Proofs

## Outcome

Reservations now snapshot a required deposit and payment deadline, customers
can submit private payment proofs without an account, authorized staff can
review those claims, and sufficient verified payment automatically confirms a
reservation when its accommodation requirements can be assigned safely.

## Customer lifecycle

New reservations begin as `PENDING` and snapshot:

- `depositPercentage` from `RESERVATION_DEPOSIT_PERCENTAGE` (default `50`)
- `requiredDepositAmount`, rounded to two decimal places
- `paymentDeadline` from `RESERVATION_PAYMENT_WINDOW_HOURS` (default `24`)

An unpaid pending reservation becomes `EXPIRED` after its deadline and stops
consuming availability. A proof submitted on time pauses expiration while its
review status remains `PENDING`.

Customers submit one JPEG, PNG, or WebP proof, up to 5 MB, using their booking
reference and contact email. Proofs are Cloudinary authenticated assets rather
than public gallery images. API responses contain only a five-minute signed
access URL; provider credentials and permanent public proof URLs are never
returned.

## Public routes

| Method | Route                                                | Purpose             |
| ------ | ---------------------------------------------------- | ------------------- |
| `POST` | `/public/reservations/payment-submissions`           | Upload one proof    |
| `POST` | `/public/reservations/payment-submissions/lookup`    | List owned proofs   |

Submission uses `multipart/form-data` fields `bookingReference`, `email`,
`amount`, `method`, optional `externalReference`, optional UUID
`idempotencyKey`, and exactly one `file`. Lookup uses JSON with
`bookingReference` and `email`. Both routes use generic ownership failures and
strict public throttling.

## Staff review

Every review route requires `payments:review`:

| Method | Route                                | Purpose                         |
| ------ | ------------------------------------ | ------------------------------- |
| `GET`  | `/payment-submissions`               | Paginated status-filtered queue |
| `GET`  | `/payment-submissions/:id`           | Details and signed proof URL    |
| `POST` | `/payment-submissions/:id/approve`   | Create one verified payment     |
| `POST` | `/payment-submissions/:id/reject`    | Reject with a reason            |

The queue accepts `status=PENDING|APPROVED|REJECTED`, `page`, and `limit`.
Approval and payment creation share one locked transaction. Rejection creates
no ledger entry. A reviewed submission is immutable, and concurrent review
attempts cannot create duplicate payments.

## Confirmation and unit assignment

Every verified ledger mutation reevaluates a pending reservation. When active
net payment reaches `requiredDepositAmount`:

- Day tours confirm immediately.
- Overnight bookings preserve valid manual unit assignments.
- Missing units are chosen deterministically by unit code.
- Units are locked and overlap is rechecked before assignment.
- The reservation changes to `CONFIRMED` only after all required units exist.

If units are unavailable, verified money remains in the ledger, the reservation
stays `PENDING`, and `reservation.auto_confirmation_blocked` is audited for
staff follow-up. Staff can replace assignments and retry confirmation. A
confirmed overnight reservation cannot be changed to an incomplete assignment
set.

## Security and integrity

- Public ownership proof uses normalized booking reference plus email.
- Upload retries support request fingerprinted UUID idempotency keys.
- Claimed amounts cannot exceed the remaining balance after verified and
  pending claims are considered.
- Reservation and unit advisory locks serialize cooperating operations.
- PostgreSQL constraints remain the final duplicate and overlap protection.
- Audit details omit proof URLs, customer email, external references, and
  idempotency keys.

## Persistence and configuration

Committed migrations:

- `20260828000000_reservation_deposits_and_payment_submissions`
- `20260828001000_payment_review_permission`

Required production configuration includes the two reservation policy values,
Cloudinary credentials, pooled `DATABASE_URL`, and direct `DIRECT_URL`. Apply
committed migrations with `npm run prisma:migrate:deploy`; never generate a
production migration with `migrate dev`.

## Verification

The milestone is covered by Zod DTO tests, deposit/expiration tests, private
media tests, proof submission/review tests, payment tests, deterministic
confirmation tests, authorization E2E tests, and Swagger contract tests.

## Deferred

- Payment-gateway checkout and verified webhooks
- Automated reminders and a dedicated expiration worker
- Admin-configurable deposit policies
- Proof retention and archival automation
- Unit preference or optimization rules
- Offline payment synchronization
