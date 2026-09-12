# Milestone 15 Prerequisite: Payment-first Reservations and Proof-review Holds

## Status

Scope revised on 2026-09-12 following owner clarification. Implement this before
stay operations. Part 1 is approved and committed as `86f7491`. Part 2 combined
submission and review holds is implemented and awaiting owner review. Legacy
booking routes remain unchanged until Part 4.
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
or silently book different dates. This is proposed handling to finalize before
implementation, including what the customer sees and how staff records resolution.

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

- Finalize payment-review request/hold schema and combined multipart contract.
  The review record begins at proof submission, not at unpaid checkout initiation.
- Unavailable-slot/partial-transfer reconciliation and customer messaging.
- Existing pending reservation/proof rollout and legacy API compatibility.
- Resubmission after rejection: recommended to start fresh checkout with new
  availability and price checks, while preserving original proof history.

## Incremental implementation and review boundaries

Complete one part, run its checks, and stop for owner review. Commit only after
the owner approves that part, then continue to the next part as authorized.

1. **Persistence and input contract foundation — approved/committed.** Add
   `BookingPaymentRequest`, its additive migration, combined multipart text DTO,
   and request-reference lookup DTO. No endpoint or inventory hold is active yet.
2. **Combined submission and review holds — ready for review.** Implement validated private file
   handling, authoritative booking snapshots, price/availability reconciliation,
   shared day-tour/overnight inventory protection, idempotency, and public lookup.
3. **Staff review and conversion.** Implement queue/detail/reject/approve;
   approval atomically transfers holds into one fully paid confirmed reservation
   and verified payment. Add review permissions and contract examples.
4. **Legacy flow transition and integration.** Prevent new unpaid reservations,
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
  been exercised against a database. No Part 2 commit or deployment occurred.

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
