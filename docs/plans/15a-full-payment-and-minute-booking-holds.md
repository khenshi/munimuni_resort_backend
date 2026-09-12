# Milestone 15 Prerequisite: Payment-first Reservations and Proof-review Holds

## Status

Scope revised on 2026-09-12 following owner clarification. Implement this before
stay operations. Parts 1 and 2 are approved and committed as `86f7491` and
`6acd4b8`. Part 3 is approved and committed as `e401252`. Part 4 is approved and committed as `2fa4089`; code implementation is complete.
The filename is retained so existing plan links continue to work. Checkout and
payment proof are submitted together; there is no separate checkout-initiation
record or pre-submission hold.

## Owner-approved business rules

- No inventory is reserved before payment, and an unpaid checkout attempt must
  not create a reservation record.
- Full verified payment is required to create a confirmed reservation.
- An on-time payment proof holds the slot while staff reviews it. This is a
  provisional review hold, not a confirmed reservation or verified payment.
- Checkout details and full-payment proof arrive in one submission.
- Public quotes and filling out checkout do not hold inventory or create records.
- A pre-submission countdown is not part of this revised flow. The earlier
  minute-window proposal is superseded; any future quote expiry needs its own
  explicit policy and does not reserve inventory.

## Proposed customer flow

1. Customer selects package/dates/guest count and receives a non-binding quote.
2. Customer submits booking/contact details, quoted total, full-payment claim,
   and private proof image together in one multipart request. Until this request,
   the backend creates no checkout, reservation, guest profile, or payment record.
3. The backend validates the request, recalculates current pricing, and rechecks
   availability under capacity/unit locks. A changed total must not be silently
   accepted as fully paid. Upload alone does not acquire inventory.
4. Acceptance atomically stores a payment-review request with immutable booking,
   contact, pricing, and policy snapshots plus a provisional inventory hold.
   This is not a reservation or verified ledger payment. A review reference is
   returned for ownership-protected lookup.
5. The hold continues throughout staff review; there is no automatic minute-based
   release of an accepted proof under the owner's review policy.
6. Staff approval verifies the full amount and atomically creates one confirmed
   reservation, guest-profile linkage, verified ledger entry, and assignments,
   transferring the hold without an availability gap.
7. Rejection releases the review hold without creating a reservation or ledger
   payment. Retain proof/review history; rejection does not prove that no real
   transfer occurred and does not automatically refund money.

The payment-review request exists only after combined checkout/proof submission.
It provides private proof review, snapshots, idempotency, and ownership before a
reservation exists. There is no persisted unpaid checkout stage. Lookup uses its
reference and matching email until a confirmed booking reference is issued.

## Availability consequence

Because filling out checkout holds no slot, another customer can secure the last
slot before the combined checkout/proof submission. If unavailable at submission,
do not create a reservation or
promise a review hold. Preserve a reconciliation record for a claimed transfer
and surface it to staff for refund/alternative resolution; do not discard proof
or silently book different dates. Evidence retention without a hold is implemented. The separate refund/alternative
resolution workflow remains to be agreed.

## Implementation scope

- Introduce a payment-review request model created only on combined submission,
  private submission linkage, review-hold persistence, and safe audit events.
  Proposed states distinguish under review with a hold, rejected, converted,
  and payment claims needing reconciliation without a hold. No awaiting-proof
  checkout stage is needed.
- Replace the mutable deposit setting for new bookings with full payment. Remove
  the old payment-window setting from the new flow through an explicit API and
  migration rollout; do not replace it with an unused minute countdown.
- Validate booking fields and exactly one proof image in a combined multipart
  request. Receive the customer's quoted total for price-change detection;
  server-calculated pricing remains authoritative. Define safe handling of
  already-transferred money when current price or availability differs.
- Revise public checkout/proof lookup and staff review contracts to operate
  before a reservation exists. Existing reference/email ownership, private
  proof media, throttling, fingerprinted idempotency, and response protections
  remain mandatory. Document the frontend contract changes explicitly.
- Acquire review holds transactionally for day-tour capacity and overnight
  accommodation inventory. Extend every relevant availability/assignment query
  and database overlap guarantee to include review holds and reservations.
  Do not implement capacity protection only in frontend checks.
- Coordinate submit/review/reject/convert and competing booking paths with
  deterministic capacity/unit locks and database uniqueness constraints.
  Approval transfers occupancy rights and records verified payment atomically.
- Full amount must be verified, not merely claimed. Partial or invalid payment
  must not produce a confirmed reservation; record financial reconciliation
  safely rather than inventing a fully paid ledger entry.
- Reviewer permissions and privacy protections remain separate from booking
  administration permissions. Automatic review timeouts and reminders are
  deferred until an explicit owner policy exists. There are no unpaid checkout
  requests to expire in the new flow.
- Align staff booking creation with payment-first behavior so it cannot create
  new unpaid reservations or bypass full-payment requirements.
- Preserve historical reservations, pricing/deposit snapshots, proofs, and money.
  Do not delete old pending reservations or reinterpret existing confirmed
  bookings without a separately agreed rollout policy.

## Decisions to finalize before implementation

- Request/hold schema and combined multipart contract are implemented.
  The review record begins at proof submission, not at unpaid checkout initiation.
- Unavailable-slot/partial-transfer reconciliation and customer messaging.
- Historical pending/proof compatibility is preserved; coordinated release and
  live database verification remain before rollout.
- Resubmission after rejection: recommended to start fresh checkout with new
  availability and price checks, while preserving original proof history.

## Incremental implementation and review boundaries

Complete one part, run its checks, and stop for owner review. Commit only after
the owner approves that part, then continue to the next part as authorized.

1. **Persistence and input contract foundation — approved/committed.** Add
   `BookingPaymentRequest`, its additive migration, combined multipart text DTO,
   and request-reference lookup DTO. No endpoint or inventory hold is active yet.
2. **Combined submission and review holds — approved/committed.** Implement validated private file
   handling, authoritative booking snapshots, price/availability reconciliation,
   shared day-tour/overnight inventory protection, idempotency, and public lookup.
3. **Staff review and conversion — approved/committed.** Implement queue/detail/reject/approve;
   approval atomically transfers holds into one fully paid confirmed reservation
   and verified payment. Reuse existing review permissions and add contract examples.
4. **Legacy flow transition and integration — approved/committed.** Prevent new unpaid reservations,
   align staff paid-booking creation and settings, preserve historical booking/
   proof access, and document frontend migration and completed behavior.

### Part 1 implementation details

- The review request requires private proof metadata and a request idempotency
  key/fingerprint. Its reservation link is nullable until approval and unique
  after conversion. Reference format is `PAYREQ-` plus 16 hexadecimal characters.
- `bookingSnapshot` stores server-owned booking/contact/catalog/pricing snapshots
  as a JSON object. The writer and versioned snapshot validation are implemented
  in Part 2; clients cannot supply a trusted snapshot through the DTO.
- Amounts are stored independently so an actual claimed transfer with a price
  or amount mismatch can be retained for reconciliation. Only matching positive
  full amounts are allowed in pending-review/approved database states.
- Database checks validate proof dimensions/type/size, reference/fingerprint,
  normalized contact email, review timestamps, reviewer/link state, and amounts.
  Historical reservations/proofs/ledger entries and settings are untouched.
- The text DTO reuses existing booking validation including date order, accepts
  multipart guest counts, and requires booking details and payment fields in one
  object. File validation is deliberately a controller/media responsibility in
  Part 2; parsing this DTO alone does not accept payment or acquire inventory.
- Fixed the clocks in two existing deadline-sensitive unit suites so verification
  does not depend on whether their August/September fixtures are now in the past.
- Verification: lint, all 38 unit suites/197 tests, build, and Prisma validation
  passed. Migration SQL was generated from the schema diff and reviewed; it has
  not been applied to a database. No route changed, so route E2E is deferred to
  the endpoint parts. Owner approved and committed as `86f7491`; no deployment
  or migration application has occurred.

### Part 2 implementation details

- `POST /api/v1/public/booking-payment-requests` receives checkout fields and
  exactly one private image together. `POST .../lookup` uses `PAYREQ-...` reference
  plus normalized contact email; mismatches return generic 404.
- Multipart fields: `packageId`, `startDate`, overnight-only `endDate`,
  `guestCount`, `firstName`, `lastName`, `email`, `phone`, optional
  `specialRequests`, `quotedTotalAmount`, `amount`, `method`, optional
  `externalReference`, UUID `idempotencyKey`, and `file`. Decimal amounts use
  strings with two fractional digits. Missing/invalid proof never acquires a hold.
- Server-owned snapshot version 1 preserves catalog, inclusions, requirements,
  resolved dates, contacts, pricing, and full-payment policy. It reuses existing
  reservation pricing/date/capacity rules without creating profiles or bookings.
- Return 201 with `PENDING_REVIEW`/`inventoryHeld=true` only after acquisition.
  Price change, amount mismatch, or unavailable capacity returns a retained
  `REQUIRES_RECONCILIATION` request with a stable conflict and
  `inventoryHeld=false`. This is evidence retention, not a confirmed booking.
  Existing packages disabled since quoting also produce no inventory hold.
  Unknown packages or incomplete/nonpositive pricing return 404/409 rather than
  creating an unusable snapshot.
- Responses include booking details, decimal totals, review timestamps, and
  five-minute signed proof access. No provider IDs, fingerprints, settings
  snapshot, or permanent proof URL is exposed. No booking reference exists
  before conversion. `inventoryHeld` describes the provisional review hold.
- Review requests count across packages against shared day-tour capacity.
  Concrete review-held units count alongside reservation requirements and use
  the existing assignment exclusion constraint. Its new owner check permits
  exactly one owner kind; old assignments retain their requirement owners.
- Existing confirmation and manual assignment overlap queries also respect
  request-owned holds. Advisory lock keys remain compatible with existing
  capacity/type/unit operations and are acquired deterministically.
- Repeated identical submissions reuse the persisted request without new holds
  or audits. Changed checkout fields or proof bytes conflict. Concurrent retry
  rechecks the key under transaction lock and cleans up unused private uploads.
  Rollback cleans up uploaded proof; response signing failure never deletes
  committed evidence. Provider failures use sanitized 502 responses.
- Staff review, rejection/release, reconciliation resolution, and conversion
  endpoints are Part 3. The new flow has no automatic review-hold expiry.
- The additive Part 2 migration has not been applied. Existing legacy creation,
  deposit settings, quote contract, and proof routes remain available until the
  Part 4 rollout; this is not yet the completed payment-first cutover.
- Verification: lint, formatting, build, Prisma validation, all 39 unit suites
  (215 tests), and all 20 E2E suites (85 tests) pass. E2E required permission to
  bind local HTTP ports outside the filesystem sandbox. Tests use mocked
  persistence/providers; migrations and live PostgreSQL concurrency have not
  been exercised against a database. Owner approved and committed as `6acd4b8`;
  no deployment or database migration application occurred.

### Part 3 implementation details

All new staff routes require `payments:review`, which the existing migration and
seed already grant to Superadmin, Admin, and Manager. No new permission or Front
Desk role grant is needed.

| Method | Route relative to `/api/v1` | Behavior |
| --- | --- | --- |
| GET | `/booking-payment-requests` | Status-filtered paginated oldest-first queue |
| GET | `/booking-payment-requests/:id` | Booking snapshot, signed proof, held units, reviewer and links |
| POST | `/booking-payment-requests/:id/approve` | Attest full payment and convert accepted hold; returns 200 |
| POST | `/booking-payment-requests/:id/reject` | Require trimmed nonempty `reason`, release hold; returns 200 |

- Queue status defaults to `PENDING_REVIEW`; `REQUIRES_RECONCILIATION`, `APPROVED`,
  and `REJECTED` are explicit alternatives. Detail/action IDs are UUIDs.
- Approval accepts only `PENDING_REVIEW` without a conflict. It checks saved
  booking identity/dates/contact/count/total against the request, and claimed/
  quoted amounts against the full total. The action attests that staff verified
  the full amount; no client timestamp, repricing, or replacement unit is accepted.
- Request, capacity/type, and unit locks serialize actions and preserve the same
  lock ordering used by submission. Every saved unit must still be active, held,
  cover the original dates, match its requirement, and satisfy exact quantities.
  Invalid holds return 409 before guest-profile or reservation creation.
- Approval creates/links the contact profile, creates a `CONFIRMED` reservation
  with saved inclusions/prices/policies/requirements, records one full verified
  payment, and links the request to both. Assignment rows change owner in place;
  no release/reacquire gap exists. All state, ledger, and audits commit together.
- Approved requests have unique payment/reservation links. A composite foreign
  key prevents linking a payment belonging to another reservation. Review-state
  constraints require both links only after approval.
- Paid-at-creation bookings retain truthful full-payment compatibility snapshots
  (`depositPercentage=100`, `requiredDepositAmount=totalAmount`) and have
  `paymentDeadline=null`. Reservation and legacy proof-review serializers/Swagger
  schemas accept this null. Legacy pending bookings still require a real deadline
  and retain existing deposit/expiration/extension rules until Part 4.
- Approval retries return the original result without new money, booking, or
  audit. Identical rejection retries preserve the original reviewer/time/reason;
  opposing actions or changed reasons return 409. Post-commit signed-proof failure
  can be retried without creating duplicate records.
- Rejection is permitted for pending-review or reconciliation requests. It
  releases only request-owned blocking rows and retains proof/assignment history.
  No payment, reservation, automatic refund, or changed review reason is created.
  Reconciliation requests are readable/rejectable but cannot be directly approved;
  refund/alternative/partial-transfer resolution policy remains separate work.
- Audits cover reservation creation, payment recording, and approved/rejected
  review, omitting contact data, proof identifiers/URLs, external references,
  and reason contents. Staff responses expose signed access and links rather
  than raw provider metadata or request fingerprints.
- Verification passes: lint, formatting, build, Prisma validation, 40 unit suites
  (243 tests), and 21 E2E suites (91 tests). Tests cover conversion, preserved
  snapshots, invalid holds, failures/retries, simulated racing review actions,
  rejection release, permission/validation boundaries, examples, and null-deadline
  serialization. Persistence/providers are mocked; migrations and PostgreSQL
  lock/constraint behavior have not been verified against a live database.
- Part 3 is approved and committed as `e401252`. Its migration remains unapplied;
  no deployment has occurred.

### Part 4 implementation details

- Removed the service paths that created unpaid reservations. Public and staff
  creation routes return 410 with combined submission guidance, are deprecated
  in Swagger, and expose no 201 success contract. Staff authorization remains.
- Staff new bookings follow the same checkout/proof request and full-payment
  approval flow; `reservations:create` cannot bypass money-review authority.
  No additional cash/offline API is assumed.
- Quotes return `payment={fullPaymentRequired:true,requiredAmount:totalAmount}`
  instead of deposit/window policy. Settings expose/update only daily capacity;
  strict validation rejects retired/unknown keys rather than ignoring them.
- Retained legacy settings database columns as unused compatibility data. No
  migration or backfill is needed for Part 4. Existing pending/confirmed booking,
  proof, deadline, ledger, refund, and snapshot behavior is unchanged.
- Frontend breaking contracts and coordinated release requirements are documented
  in the [transition guide](./payment-first-frontend-transition.md).
- Verification passes: lint, formatting, build, Prisma validation, 40 unit suites
  (242 tests), and 21 E2E suites (95 tests). Retirement, preserved ownership lookup,
  full-payment quote output, strict settings validation, guards, and Swagger
  deprecation/error contracts are covered. Part 4 is approved and committed as `2fa4089`;
  prior migrations remain unapplied, and live PostgreSQL verification is pending.

## Verification

- Filling out checkout creates no persisted checkout, reservation, guest profile,
  payment, or inventory hold.
- Quotes remain non-binding; multiple checkouts may target the same slot.
- Combined checkout/proof acceptance acquires a review hold only after current
  price and availability checks. Missing/invalid proof cannot acquire a hold.
- Accepted holds remain during review without automatic countdown expiry.
- Two competing submissions cannot acquire the same last unit/capacity.
- Approval creates one fully paid reservation and payment, preserving snapshots;
  retries and concurrent review cannot duplicate booking or ledger entries.
- Rejection releases held inventory; unavailable/partial payment claims retain
  evidence and do not produce confirmed reservations.
- Price-change detection, combined request validation, ownership failures, private media,
  permissions, audits, and public throttling are covered.
- Migration preserves existing booking and financial history.
- Update Zod/Swagger and integration contracts, then run lint, unit tests, build,
  route E2E tests, formatting, and proportionate Prisma verification.

## Following work

Return to [Milestone 15 stay operations](./15-check-in-active-stay-and-check-out.md)
after this prerequisite passes. Complete guest lists are required at check-in
and throughout active stays. Room changes are prohibited. Admin-configurable
overnight/day-tour arrival/departure times are part of the later stay milestone.

## Decision log

- 2026-09-12: Initial draft proposed unpaid pending reservation holds.
- 2026-09-12: Owner superseded that proposal: no unpaid reservation or initial
  inventory hold; on-time payment proof holds inventory during review.

- 2026-09-12: Owner requires checkout and proof in one submission. Removed the
  proposed unpaid checkout-initiation stage and pre-submission minute countdown.
