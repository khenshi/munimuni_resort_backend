# Milestone 16 Plan: On-site Equipment Rentals

## Status

Plan approved as `6c5fafc`, 2026-09-13. The owner confirmed on-site rental only, full
payment before issuance, and outstanding rentals blocking stay checkout.
The owner subsequently selected checked-in guests only, prepaid duration and
extensions, and staff-assessed extra charges with reasons and payment history.
Owner-configurable daily availability and usage-cutoff clocks apply in
Asia/Manila; owner-approved defaults are 06:00 opening and 17:00 cutoff.
Implementation is approved through Part 4 (`6c0fc92`); see the
[completion record](../completed/16-on-site-equipment-rentals.md). This historical
plan retains decisions and increment details. Migration application and deployment
remain separately authorized work.

## Confirmed rules

- Equipment is rented on the spot while the customer is already at the resort.
  No advance rental booking, public reservation or inventory hold is in scope.
- Only guests linked to a CHECKED_IN reservation may rent equipment. Both
  overnight and day-tour stays qualify; standalone walk-in rentals do not.
- Full rental payment must be verified before physical equipment is issued.
- Timed rental duration is selected and fully prepaid before issue; extensions require
  additional payment before extending. PER_DAY covers the remaining service day
  until the configured cutoff; PER_USE remains a fixed charge with the same cutoff.
- Owner-configurable opening and cutoff clocks define same-day rental hours,
  using the existing settings authorization (`settings:update`) and audit patterns.
  Clocks must be valid HH:mm, with opening strictly before cutoff; no overnight
  availability window. Defaults are 06:00 opening / 17:00 cutoff, Asia/Manila.
- All rental modes must stop being used and be returned by their saved cutoff.
  Issuance is allowed at/after opening and strictly before cutoff. Extensions
  must stay within the allowed window; timed requests ending beyond it are rejected rather
  than silently shortened or charged as a full hour for less time.
- Staff assess late/damage charges manually, recording the amount, reason and
  actor; retain charge and payment history. Automatic fee calculation is deferred.
- Unreturned equipment and unpaid rental charges block linked stay checkout.
- Existing stay rules and immutable booking prices remain unchanged.

## Configurable timed prices

Owner requested prices for custom time intervals, such as PHP 50.00 per
3 minutes, PHP 20.00 per 10 minutes, and PHP 40.00 per 60 minutes.
Extend the equipment type's pricing contract to support a positive whole-minute
interval with a positive decimal-string price, editable through equipment
management permissions. Part 1a implements PER_INTERVAL; PER_HOUR retains
its existing hourly meaning.

Propose one current rate per equipment type initially. Each example may be a
rate on a different type or a later edit to the same type. Multiple simultaneous
packages on one type would require a selectable rate catalog and is not assumed.
For timed rentals, staff select a positive whole number of prepaid blocks:
price = rate price × blocks × issued item quantity; duration = interval minutes
× blocks. For example, two 3-minute blocks at PHP 50 cost PHP 100 per item
and provide 6 minutes. No fractional blocks or automatic prorating.

Initial issuance and each paid extension snapshot the price, minute interval,
block count and quantity. Catalog changes affect new purchases, preserving
already-paid duration and history. Purchased blocks must fit entirely before
the permitted cutoff; a 3-minute block at 16:58 cannot fit a 17:00 cutoff.
PER_USE and same-day PER_DAY prices retain their confirmed meanings.
Existing PER_HOUR profiles resolve to 60 minutes during purchase calculation;
minute intervals must not silently change existing per-use or daily pricing.

## Existing foundations and impact

Equipment types already support INDIVIDUAL assets and QUANTITY stock, with
PER_USE, PER_HOUR and PER_DAY prices. Operational availability currently means
inventory minus unavailable stock; it does not account for issued rentals.
Rental availability must subtract active issuance without overwriting physical
stock or maintenance counts. Stock/status edits must not bypass rental ownership.

The existing Payment model belongs to a reservation. Rental money must remain
separate from accommodation settlement so it cannot accidentally overpay a stay
or satisfy its booking balance. A rental ledger or explicit financial ownership
extension is avoided by the Part 1b rental-only ledger; historical payment rows
stay intact.

Proposed records capture renter/link, staff actor, issued items/quantities,
price and pricing-mode snapshots, verified payment evidence, and actual issue/
return timestamps. Daily rentals end at the configured cutoff on the issuance date.
Individual assets require one current rental owner; quantity issuance must stay
within usable stock under transaction locks. Retry handling must avoid duplicate
payments, issuance and returns, while retaining safe audit history.

Linked issuance, payment correction and stay checkout must share the existing
reservation lock, then acquire equipment locks in a consistent order. Readiness
and checkout must use the same outstanding-rental check inside the transaction;
a UI warning alone is insufficient. Every rental links to an existing stay;
there is no standalone renter flow. Returned equipment can release inventory
while outstanding charges continue to block stay checkout.

## Closing and outstanding equipment

The usage cutoff applies to all equipment, including overnight guests; it
defaults to 17:00 Philippine time and is configurable by the owner. No cross-day
rental or extension is permitted. With the default cutoff, one prepaid hour issued at 16:00 ends at 17:00; the same request
at 16:30 cannot fit before closing and is rejected. A daily rental at 15:00
still pays the configured daily price and ends at 17:00.

The API enforces issuance and extension times, but physical cessation and
collection require staff action. Never automatically mark equipment returned or
release inventory at the cutoff. Unreturned items remain outstanding/overdue,
block stay checkout, and appear in staff queues until an actual return is recorded.
Returns and charge payments remain recordable after closing so staff can resolve
outstanding rentals. The cutoff does not alter saved stay schedules.

## Settings changes

Propose snapshotting the operating window at issuance, alongside prices, so an
owner edit does not unexpectedly shorten an already-paid rental. New issuance
uses the new window; extensions must respect both the saved cutoff and the
current operating window and cannot extend a daily/per-use rental beyond its
saved same-day cutoff. Applying a new cutoff to equipment already issued would
require an explicit staff workflow rather than changing history silently.

Owner confirmed the default opening time is 06:00. These rental clocks are
separate from overnight/day-tour check-in/out settings.

## Proposed implementation defaults for review

- Positive whole prepaid time blocks with exact minute-based due times; daily rental
  charges cover the remaining issuance date until the saved cutoff. No
  automatic late-time rounding or automatic late charges.
- Price snapshots for initial issuance and each paid extension; catalog edits
  do not change existing purchased time.
- Rental-specific charges/payments keep booking balances untouched. Extra
  charges must be settled before stay checkout, even after all items return.
- Outstanding issued items continue blocking checkout until their return is
  recorded. Loss/write-off resolution is not silently treated as a return;
  its policy can be defined separately if required.

## Proposed owner-reviewed parts

1. Foundation: rental opening/cutoff settings, configurable minute-interval
   equipment pricing, approved policy, Prisma ownership/ledger models and constraints,
   snapshots, permissions and DTO contracts. Add migration and validation tests;
   expose no issuance action until its transaction is implemented.
2. Paid issuance: staff-only immediate availability, verified full payment and
   issuance as one atomic operation; individual/quantity allocation, retry and
   audit protection; preserve existing reservation financial behavior.
3. Returns and stay protection: return accounting, operational condition updates,
   policy-approved charge settlement, and transactional checkout blockers.
   Partial returns require an explicit supported contract or clear rejection.
4. Staff queues and integration: paginated active/history listings, approved
   overdue semantics, Swagger examples, frontend guide and milestone closeout.

Implement one approved part at a time, stop for review, and commit only after
owner approval. No frontend contract guide will describe rental APIs as available
before implementation. Deployment and live PostgreSQL verification are separate.

## Verification expectations

Cover full-payment rejection, inactive/non-rentable equipment, unavailable assets,
insufficient quantity, repeated issuance/return requests, price snapshot stability,
return ownership, permissions, safe audits and stay checkout blockers. Cover
configured opening/cutoff boundaries (including default 17:00), invalid clock
windows, settings snapshots, custom 3/10/60-minute prices, whole-block totals,
invalid intervals, rate snapshots, legacy hourly compatibility, all pricing modes, no cross-day use, and
unreturned inventory remaining blocked after closing. Test ledger
corrections without changing booking settlement. Validate route schemas and error
responses; run lint/unit/build and route E2E checks. Live database verification
must include competing issuance, stock edits, and issuance versus stay checkout.

## Part 1a — rental hours and interval pricing (approved as `cc6749f`)

The foundation is split for review. Part 1a implements settings and equipment
catalog contracts before introducing rental ownership or money records.

- GET/PATCH `/settings` includes rentalOpeningTime/rentalCutoffTime, default
  06:00/17:00. Strict HH:mm validation and the locked stored-window check prevent
  partial/concurrent edits creating an inverted window; changes are audited.
- Existing equipment type create/update/list/detail supports PER_INTERVAL with
  rentalPrice and rentalIntervalMinutes (1–1440). Minutes are required for interval
  pricing and prohibited on other modes. Partial edits validate against stored
  values under a row lock; switching away clears minutes.
- Existing PER_HOUR stays per hour, with null interval metadata; no legacy rates
  or operational inventory counts are rewritten. Responses add nullable minutes.
- Migration `20260913000000_rental_hours_and_interval_pricing` adds settings,
  enum value, minute field and database checks; it remains unapplied.
- Verification passes lint, formatting, build, Prisma validation, 44 unit suites
  (315 tests) and 22 E2E suites (110 tests). Persistence is mocked.

Next: Part 1b rental ownership, immutable purchased-rate snapshots, ledger and
permissions. Part 1a does not create/issue rentals, accept rental money, enforce
cutoffs on usage, or add checkout blockers; those require later transactions.

## Part 1b — ownership, purchased rates and ledger (approved as `4c5d109`)

- EquipmentRental links one stay and one equipment type per rental, with quantity,
  equipment/tracking snapshots, saved service date/hours, due/actual return times,
  actor metadata and retry identity. ISSUED/RETURNED tracks physical return;
  financial clearance is determined separately from charges/payments.
- Historical individual asset assignments use composite foreign keys to enforce
  matching rental/asset equipment types. Current asset occupancy has a primary
  key per asset and references its historical assignment. Quantity ownership is
  outstanding rental quantity; usable-stock checks need locked service mutations.
- EquipmentRentalCharge stores INITIAL/EXTENSION purchased snapshots or EXTRA
  staff reasons. EquipmentRentalPayment is independent of reservation Payment,
  with amount/method/reference, actor and void-correction metadata. Charges and
  payments retain retry keys/fingerprints. No refund automation or charge deletion
  flow is introduced. Return does not clear outstanding financial liability.
- Version 1 rate snapshots validate price, minute interval, blocks, quantity,
  amount, saved hours/date and start/due instants. Pure calculation uses decimal
  arithmetic, per-item totals, hourly=60-minute compatibility, and same-day
  per-use/day cutoffs. It rejects purchases outside hours or beyond the cutoff.
- Migration `20260913001000_equipment_rental_foundation` creates tables/keys and
  quantity, clock, timestamp, charge-kind, initial-charge uniqueness and payment
  void checks. It changes no existing money or inventory records and is unapplied.
- Default permissions: all four staff roles read/issue/return/take payments;
  management alone assesses extra charges and voids incorrect rental payments.
  Permission grants are additive; routes must enforce these keys in later parts.
- Verification passes lint, formatting, build, Prisma validation/schema diff,
  46 unit suites (343 tests), and 22 E2E suites (110 tests). Database constraints
  and concurrent mutation tests require a designated live development database.

No controller/module routes are registered. The next paid-issuance increment must
implement inventory locks and stock/status mutation protection, verified full
payment, safe audits and retries. Stay checkout must reject outstanding rentals
transactionally before any usable issuance API is released; the checkout guard
cannot wait for deployment of a later return/charge refinement.

## Part 2 — paid on-site issuance (approved as `9dd9c61`)

- POST `/equipment-rentals` requires both rentals:issue and rentals:payments.
  Staff attest payment already received; there is no gateway verification or
  unverified proof hold for rentals. Exact full payment, checked-in stay, current
  expected price/interval, active rentable type/category and free equipment are
  rechecked before any rental/charge/payment write.
- Individual assets can be selected explicitly or allocated automatically in
  stable order. They must match the equipment type and quantity, be operational
  and free. Quantity issuance subtracts outstanding rented counts from usable
  stock without changing physical or maintenance totals.
- Type locks serialize issuance with catalog/stock/asset mutations; assets lock
  afterward in sorted order. Settings/category share locks protect saved policy.
  Stay issuance and checkout share reservation locks. Audit/charge/payment/
  ownership records commit together; errors roll back the operation.
- A request UUID key plus normalized request/actor fingerprint makes identical
  retries return original issuance, even after pricing or clock changes. Reusing
  a key with different details/actor returns 409. Clients must persist the key
  across retries rather than create one per network attempt.
- GET `/equipment-rentals/availability/:id` reports non-binding operational
  quantity, catalog rate and hours; outside-hours flags are separate from physical
  stock. GET `/equipment-rentals/:id` returns saved rates and independent balances.
  Both require rentals:read; these routes do not create holds.
- Stock responses add stock.rented; available = total - unavailable - rented.
  Deactivating/non-rentable types with equipment out, shrinking usable stock below
  rented counts, or changing occupied asset identity/condition/status rejects.
  Asset notes remain editable; assets with rental history cannot change type.
- Stay readiness/check-out adds RENTAL_ITEMS_OUTSTANDING and RENTAL_PAYMENT_DUE.
  Returned equipment with charges due remains financially blocking; voided rental
  payments do not settle charges. Rental money cannot pay booking balances.
- Verification passes lint/format/build, 47 unit suites (364 tests), and 23 E2E
  suites (121 tests). Simulated concurrency/rollback is not live PostgreSQL proof.
  No new migration; foundation/config migrations remain unapplied.

Return, extra-charge, payment-correction and prepaid-extension actions are next.
Issuance must not be deployed as an isolated operational workflow before returns
are available. No automatic cutoff release or automatic refund is introduced.

## Part 3 — full returns and rental financial actions (approved: 323b2de)

- POST `/equipment-rentals/:id/return` records an entire rental return with a
  condition for every individual asset, or damagedQuantity for a quantity pool.
  Partial returns are explicitly unsupported. It verifies ownership, locks
  equipment, clears only this rental's current ownership, preserves assignments,
  records actual return/actor/assessment and retains charges/payment history.
- Damaged assets become DAMAGED/MAINTENANCE; damaged pool items increment
  unavailableQuantity without changing total. If no usable physical inventory
  remains, the type becomes INACTIVE. Retry identity/assessment prevents counting
  damage twice. Returns remain allowed after closing; no automatic return occurs.
- POST `/:id/charges` assesses a positive EXTRA charge with a staff reason.
  POST `/:id/payments` takes the exact full outstanding rental balance; partial,
  zero-due and overpayments reject. POST `/:id/payments/:paymentId/void` retains
  reason/actor/time and restores debt without refunding cash or deleting charges
  or purchased time. Incorrect charges/refunds/loss write-offs have no new action.
- POST `/:id/extensions` fully prepays timed blocks from the existing due time.
  Current expectedDueAt/rate must match; the stay/rental must remain active and
  financially settled before purchase. Only PER_INTERVAL/PER_HOUR qualify;
  extensions must be purchased strictly before the current due time, within the
  same service day and saved/current opening/cutoff intersection. Settings edits
  cannot extend an already-issued rental beyond its saved closing clock.
- Return requires rentals:return; charges require rentals:charges; payment
  requires rentals:payments; void requires rentals:void-payment; extension
  requires rentals:issue plus rentals:payments. New financial actions require a
  linked CHECKED_IN stay; identical recorded retries remain safe after departure.
- Shared reservation locks serialize all actions with stay checkout; row/type/
  asset locks protect current accounting. Request keys/fingerprints, server times
  and transactional safe audits prevent duplicate writes and retain evidence.
  Response includes returnAssessment/returnedByUserId and payment void reason/actor.
- Migration `20260913002000_rental_operation_retries` adds nullable return/void
  request identity and return assessment with all-or-none checks. Historical
  absent metadata stays absent; no fabricated attendance or financial backfill.
- Verification passes lint/format/build, Prisma validation/schema diff,
  48 unit suites (376 tests) and 23 E2E suites (131 tests). All three rental
  migrations remain unapplied; mocked rollback/concurrency needs live validation.

## Part 4 — staff queues and integration guidance (approved: 6c0fc92)

GET `/equipment-rentals` requires rentals:read. Optional status ISSUED/RETURNED,
overdue true/false, reservationId/equipmentTypeId, search (reference or saved
name), inclusive Manila service-date from/to and page/limit apply before counting
and pagination. Both overdue values imply ISSUED; RETURNED plus overdue rejects.
At dueAt a rental is overdue; before dueAt it is not. Physical return alone ends
active ownership, so returned history still exposes any rental debt. Stable
issuedAt/id descending ordering and a repeatable-read transaction keep each
response's page and total consistent. Defaults page 1/limit 20; maximum limit 100.

No new migration is needed. Verification: lint, formatting, build, 48 unit suites
(380 tests) and 23 E2E suites (132 tests). Persistence remains mocked. The
frontend transition guide includes available queues and nonproduction rollout
checks. All three rental migrations remain unapplied; no deployment occurred.

Implementation is approved; the completion record documents delivered scope and
remaining rollout validation.
