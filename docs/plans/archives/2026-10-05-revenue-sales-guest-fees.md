# Revenue, Completed Sales, and Guest Booking Fees — Implementation Record

**Completed locally:** 2026-10-05. Backend implementation and local verification are
complete. Resort deployment, configured-database migration and frontend construction
remain separate work. No commit, push or production mutation was performed.

## Delivered behavior

- Configurable fixed change/cancellation fees, defaulting to PHP 0.00. Guest-safe
  policy route, immutable accepted quote, explicit acknowledgement, approval-only
  fees, capped cancellation retention, uniform change charges and permissioned
  full waivers with private reasons. Existing guest requests retain their legacy
  terms. New direct staff actions are fee-free, including older staff previews.
- Read-only `/revenue/summary`, `/revenue/trends`, `/revenue/transactions`, and
  `/revenue/sales`; `revenue:read` granted to new Finance, Admin and Superadmin.
  Finance has no new operational/payment feature permissions.
- PostgreSQL decimal aggregation over canonical payments/refunds, Manila dates,
  366-day limit, zero-filled trends, stable unified pagination including voids,
  independent cumulative collection and unpaid agreed refund obligations.
- Booking and rental charge snapshots at checkout; snapshots remain fixed after
  corrections and idempotent checkout retries. Separate cancellation retention
  on settlement approval. Legacy completed stays without snapshots are counted
  explicitly and excluded instead of reconstructed.
- New refunds blocked after checkout, unpaid agreed payouts block checkout, and
  rental payment correction voids allowed for checked-in or checked-out stays.
- Additive migration `20261005000000_revenue_sales_guest_fees`: settings,
  optional preview/request quote JSON, settlement fee details, nullable historical
  sales values, immutable quote/sales triggers, permissions and Finance role.
  Existing financial records and custom grants are preserved.
- Swagger response examples and the frontend integration guide are aligned.
  No dependency additions or second cash ledger. No speculative reporting indexes.

## Verification

- `npm run lint`: passed.
- `npm test -- --runInBand`: 69 suites, 729 tests passed.
- `npm run build`: passed.
- `LOG_LEVEL=silent npm run test:e2e -- --runInBand`: 33 suites, 242 tests passed.
  HTTP tests used temporary localhost servers outside the restricted sandbox.
  One intermediate payment-submission route test returned an isolated 404;
  the final full run passed without changes to that unrelated route.
- All 45 migrations applied from scratch to an explicitly approved disposable
  PostgreSQL 17 container, including a fresh database after finalizing the trigger.
- `node tests/revenue-database.test.mjs --isolated --container
munimuni-revenue-test-20261005 --database revenue_test2`: passed. Uses prepared
  SQL and repeatable-read transactions to execute the report service's actual
  queries. Checks exact decimal reconciliation, rental mirror de-duplication,
  Manila daily boundaries and empty buckets, payout-method filtering, cumulative
  scope, void history/restatement, Finance grants, immutable sales and fee quotes,
  and nonnegative fee constraints. Its guarded Docker/psql harness uses no new
  dependencies and does not read `.env` or connect to the configured resort DB.
- Production workload performance and full external workflow concurrency were
  not benchmarked. No provider payouts, OTP delivery or frontend UI validation
  was performed. Local SQL/HTTP evidence is not production rollout evidence.

## Rollout and compatibility

1. Back up the target database and coordinate the migration with backend and
   frontend releases. Fee disclosure/acknowledgement must be deployed before
   accepting new fee-aware requests. Existing previews require renewal for guest
   submission; already submitted legacy guest requests retain their terms.
2. Confirm rental canonical-ledger backfill; any unlinked legacy rental payment
   makes reports return 503 rather than silently omit money. Investigate anomalies
   before enabling the report UI; this milestone does not repair production history.
3. Review existing CHECKED_OUT bookings with outstanding agreed refund obligations
   before rollout; the new cutoff cannot be used to record a new payout on them.
   Resolve any historical obligation with an explicit operational decision rather
   than reopening stays or silently rewriting financial history.
4. Apply additive migrations using `DIRECT_URL` and `prisma migrate deploy`.
   Regenerate/deploy the matching Prisma backend. No reset or demo seed.
5. Verify effective role grants. Existing custom Finance grants are preserved by
   migration; investigate them if the deployment already had a role with that key.
   Existing tokens need refresh/sign-in to pick up newly granted permissions.
6. Configure both fee rates through authorized settings updates (defaults 0.00),
   verify booking-management feature flags and guest confirmation UX, then verify
   quote preservation, waivers, payout recording and completed-sale behavior.
7. Surface `legacyCompletedStaysWithoutSnapshot` in sales reports; do not fabricate
   historical completion values. Evaluate representative production query plans
   before deciding on additional indexes. Roll back the application only with
   compatibility review; preserve all new financial history and saved sales.

## Original approved plan

The following preserves the design and business decisions before implementation.
Runtime source and the current frontend guide supersede proposed API details.

# Revenue, Completed Sales, and Guest Booking Fees Plan

**Status:** Planning only. Reporting scope, Finance role setup, sales recognition, and guest booking fee rules are confirmed. No implementation or database change has been made for this plan.

**Last updated:** 2026-10-05

## Objective and confirmed decisions

Track recorded money received and money returned through paid refunds. Include
booking payments and equipment rental payments. This is a cash-movement report,
not earned-revenue accounting or a profit report. Expenses, payroll, taxes,
gateway fees, bank reconciliation, CSV exports, forecasts, and other reporting
modules are outside this milestone.

- Incoming payments count on `Payment.receivedAt`, regardless of stay dates.
- Outgoing refunds count on `PaymentRefund.refundedAt`, regardless of the
  original payment date. A refund can therefore reduce a later period.
- A staff-recorded refund attests that the payout has already been completed.
  Recording it is not a request to send money. Outstanding settlement promises
  remain separate until staff records the completed payout.
- Show totals, daily/monthly trends, and paginated payment/refund history.
- Revenue access is intended for Finance, Admin, and Superadmin.
- Add a built-in Finance role with revenue viewing only. Do not grant payment
  history access, refund recording, or other operational permissions to this role.
- Exclude voided payments and refunds from totals and trends, but show them in
  transaction history with a clear `VOIDED` status. Voids recalculate the original periods;
  they do not create new cash movements in the void period. Historical reports
  are live and can change after corrections or backdated entries.
- Report `moneyReceived`, `refundsPaid`, and `netRevenue`, where
  `netRevenue = moneyReceived - refundsPaid`. Net revenue can be negative.
  Return amounts as decimal strings in PHP with two fractional digits.
- Agreed refunds awaiting payout, unpaid charges, quotes, pending/rejected
  proofs, and booking totals are not cash movements. Retained cancellation
  fees are already part of received money; do not add them again.

## Cash held and completed sales

The cash tracker includes received payments for future, active, completed, and
cancelled bookings, less completed refunds. Possible future refunds do not reduce
cash held before payout. Show outstanding agreed refund obligations separately;
they are not the total of all hypothetical refunds that could arise later.

Period totals describe movement during the selected dates. To answer how much
recorded money the resort currently holds, also provide a cumulative ledger
total through an `asOf` timestamp: all non-voided payments received by that time
minus all non-voided refunds paid by that time. Date/source/method filters on
period reports must not silently turn this cumulative figure into a period total.
Call it `netCollectedToDate`; expenses, transfers, opening cash balances, and
unrecorded movements are excluded, so it is not a reconciled bank/cash balance.
Historical cumulative totals follow the same correction/restatement policy.

Completed-stay sales are a separate measure recognized at server-recorded
`checkedOutAt`. Advance collection does not recognize a completed sale. Checkout
recognition does not add another receipt to the cash ledger. The sales basis is
the final settled booking charge value, including extras, additional charges,
and approved change-fee adjustments. Equipment rental sales are recognized
at the linked stay's checkout too, using final rental charge values rather than
payment rows. Report booking and rental sales separately and provide their
combined completed-sales total without counting rental charges twice.
Show retained cancellation fees separately from completed-stay
sales; a cancelled booking does not qualify as a completed stay. Recognize the
retained fee on the approved cancellation settlement date, without adding a new
cash receipt. Any completed-sales report must preserve the value at completion
rather than derive it from subsequently
voided payment records.

The user intends checkout to end refund eligibility. Current code does not yet
enforce this: `PaymentsService.recordRefund` loads the booking and checks refund
limits but does not reject `CHECKED_OUT` status. Implement an explicit checked-out
refund restriction under the existing reservation lock before relying on this
sales-finality rule. Correction voids remain allowed after checkout. They restate
cash collection/refund totals under the normal void policy, while the completed
sales value remains fixed. A correction does not reopen the stay or permit a
post-checkout refund payout. The sales milestone must preserve a completion
snapshot of booking and rental sales atomically with checkout, independently of
subsequent payment/refund corrections. Repeated checkout must not duplicate sales.
Outstanding agreed refund obligations must be fully paid before checkout; inspect
existing readiness gates and add any missing guard under the same reservation
lock, so the post-checkout refund cutoff cannot strand a promised payout.
Rental correction voids currently require a checked-in linked stay; the confirmed
post-checkout correction policy requires changing that gate while preserving
permissions, locking, audit history, and the fixed completed-sales snapshot.
This section records the sales distinction and prerequisite; a complete sales API
and persistence design must be finalized before expanding the revenue milestone.

Example: a PHP 5,000 payment in October and a PHP 1,000 paid refund in November
produce October net revenue of PHP 5,000 and November net revenue of PHP -1,000.
An approved proof becomes eligible only after it creates a payment, but is
attributed to that payment's saved `receivedAt` (currently the submission time),
not the later approval time.

## Guest change and cancellation fees

### Confirmed policy

- Add two independent fixed PHP amounts to the singleton resort settings:
  `bookingChangeFee` and `bookingCancellationFee` (proposed field names).
  Administrators can change them through the existing settings API and
  `settings:update` permission. Use PostgreSQL decimals and decimal-string DTOs,
  with nonnegative values and two fractional digits. No percentages, timing
  tiers, or extra refund-processing fee are included.
- Fees apply to guest-originated requests only after staff approval. Pending,
  rejected, withdrawn, expired, and superseded requests create no fee charge.
  This addition does not automatically charge unrelated staff-originated direct
  changes or cancellations.
- Apply the same fixed change fee to every approved guest amendment, whether
  the revised booking is more expensive, cheaper, or unchanged in price. Add
  the fee to revised payable booking charges. It can reduce a refund or create
  an additional balance that must be paid before check-in.
- Deduct the cancellation fee from refundable money. Cap the applied fee at
  that refundable amount; the refund cannot become negative and cancellation
  creates no new fee debt.
- Admin and Superadmin may waive the fee using a dedicated
  `booking-fees:waive` permission (proposed key), alongside the existing request
  approval authority. Require a nonempty internal reason and retain the
  configured, applied, and waived amounts. Other reviewers cannot waive fees.
  Waivers occur during approval; later fee editing is outside this milestone.
- Save the fee policy and financial quote on the preview and submitted request.
  Later settings changes do not reprice pending requests. Existing requests
  submitted before fee disclosure must not acquire a new automatic fee.

No opening fee amounts were specified. Proposed safe migration/default values
are `"0.00"` until an authorized settings user configures the resort's rates.
This does not prevent a zero-fee policy. Preserve historical settlements and
retained fees; do not recalculate them from new settings.

### Guest and staff workflow

1. After the guest obtains existing booking-management access, show the fixed
   change and cancellation fees before they choose an action. Expose only
   guest-safe fee policy fields through booking-management responses, rather
   than granting access to staff settings.
2. Reuse `POST /public/booking-management/preview` to quote the full outcome.
   For cancellation, show refundable money before fees, configured fee, capped
   applied fee, and net refund. For changes, show revised charges, change fee,
   revised total payable, net refund if any, and additional balance due.
   State that the request needs approval and no fee is charged for a rejected
   or withdrawn request.
3. Require explicit guest acknowledgement of that server quote before
   submission. Bind acknowledgement to the preview token, request kind,
   booking version, fee snapshot, and financial outcome. The server computes
   all amounts; never trust client-supplied fees or refund totals. Expired
   previews require a fresh quote and acknowledgement.
4. Submission saves the accepted quote with the existing idempotent request.
   It does not collect money, approve a refund, or assess a fee yet. Inventory
   protection and existing pending-request/check-in rules remain in force.
5. Staff review shows the accepted quote. On approval, use the saved fee policy
   and optionally an authorized full waiver. A waiver can lower the guest's
   cost or increase the refund; notify the guest of the resulting amounts.
   Do not use arbitrary `agreedRefundAmount` reductions to retain undisclosed
   fees on this policy-based guest flow. Require the approval refund amount to
   match the server calculation; preserve historical/legacy settlement handling.
6. Recheck the booking, payments, previous refund promises, and assignments
   under existing locks. If intervening financial changes make the accepted
   quote stale, require a fresh guest preview/acknowledgement rather than
   silently approving higher charges or a smaller refund. A settings edit
   alone does not invalidate an already submitted fee quote.
7. Apply the approved amendment/cancellation, fee adjustment, settlement,
   revision, audit, and existing notifications in the same transaction. Replays
   must not duplicate fees or settlements. Internal waiver reasons remain
   private; guest responses/notices show the fee and waived amount only.
8. Staff collects any change balance through existing payment routes. For a
   cancellation or cheaper change, staff pays the net refund externally and
   then records its completed payout, including partial payouts through the
   existing linked-settlement flow. No automatic payout is introduced.

### Calculation and reporting

Use money available after subtracting prior completed refunds and outstanding
agreed refund obligations; do not promise the same funds twice.

For cancellation, let `R` be the currently refundable money:

```text
appliedCancellationFee = waived ? 0.00 : min(savedCancellationFee, R)
netRefund = R - appliedCancellationFee
```

For a change, let `P` be revised payable booking charges including existing
additional charges/adjustments, and `A` be available net payments:

```text
appliedChangeFee = waived ? 0.00 : savedChangeFee
revisedPayable = P + appliedChangeFee
netRefund = max(0.00, A - revisedPayable)
additionalBalanceDue = max(0.00, revisedPayable - A)
```

Keep prior fees in `P` exactly once, and append only the newly approved fee.
For example, PHP 5,000 refundable with a PHP 500 cancellation fee produces a
PHP 4,500 refund and PHP 500 retained. A PHP 500 fee against PHP 300 refundable
is capped at PHP 300, leaving zero refund and no debt. A PHP 5,000 paid booking
changed to PHP 4,000 with a PHP 200 change fee produces a PHP 800 refund.

Assessing or retaining a fee creates no new cash receipt. The cash report changes
only on actual additional payment, completed refund payout, or correction void.
Approved change fees form part of completed booking sales at checkout. Applied
cancellation fees appear in the separate retained-cancellation-fee measure on
approval; waived/capped-away amounts are not sales or receipts. Avoid counting
the retained amount again when the guest's net refund is recorded.

### Required changes and boundaries

Current previews return `maximumRefund` and `balanceDue`, and approval derives
the retained fee as refundable excess minus the staff-agreed refund. They do
not quote a configurable fee to the guest. Replace this discretionary derivation
for the new guest policy flow with explicit snapshotted fees and the server
calculations above. Review compatibility of existing DTO fields so a frontend
cannot display a pre-fee maximum as the promised final refund.

Extend settings persistence/DTOs/examples, preview and request financial
snapshots, guest acknowledgement, staff approval/waiver DTOs, settlement/history
responses, foundation permissions, and additive migrations as needed. Use
existing booking financial adjustments and linked refund settlements rather
than adding another cash ledger. Store assessed change fees as charges even
when unpaid; do not mislabel those amounts as money already retained.
Finalize the snapshot schema and legacy-request compatibility during design.
Update the canonical frontend guide for fee policy display, confirmation,
waivers, stale quotes, balances, and net refund messaging. Staff/customer frontend
implementation remains separately tracked, but backend contracts must support
disclosure and acknowledgement before the request is accepted.

## Repository findings and data ownership

- `Payment` is the canonical ledger and distinguishes reservation initial,
  balance, additional-charge, and equipment-rental payments through `purpose`.
  Booking reporting includes all three reservation purposes, including extras
  and subsequently paid additional charges.
- `PaymentRefund` stores actual payouts, optional settlement links, refund
  method/date, and void metadata. Staff recording means the payout is complete;
  settlement promises are separate.
- Rental issuance and extensions create a canonical `Payment` and link the
  legacy `EquipmentRentalPayment` through `ledgerPaymentId`. Migration
  `20260926040000_centralize_rental_payments` backfills historical links.
  Read `Payment` once; never sum both payment tables.
- Reporting must confirm this migration/backfill is present before rollout.
  Investigate unlinked historical rental payments if found; do not silently
  omit them, double-count them, or introduce a new reporting backfill here.
- Existing ledgers, corrections, payment approval and refund flows remain the
  source of truth. Do not create a revenue table, cached totals, new cash-entry
  endpoints, or copy financial history into another ledger.
- The repository's foundation role definitions do not currently define Finance,
  although the frontend guide mentions Finance users. Add the confirmed role;
  do not assume that a deployed role exists or change its grants implicitly.

## Proposed API and reporting defaults

Create a focused `revenue` NestJS module with a thin controller, service-owned
queries, Zod DTOs, Swagger examples, and the existing guards/serialization.
All routes are authenticated, read-only, under `/api/v1/revenue`:

| Route                       | Purpose                                                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /revenue/summary`      | Received/refunded/net period totals, payment/refund counts, breakdowns by source/method, plus separately scoped cumulative net collection and outstanding agreed refunds |
| `GET /revenue/trends`       | Daily or monthly buckets, each with received/refunded/net totals                                                                                                         |
| `GET /revenue/transactions` | Combined payment/refund history with stable server pagination                                                                                                            |

Common filters: `from` and `to` as inclusive Manila calendar dates, `source`
(`ALL`, `BOOKING`, `EQUIPMENT_RENTAL`), and optional existing `PaymentMethod`.
Default date range is the current Manila month through today; accept both dates
together or neither, reject reversed/invalid ranges, and cap each query at 366
calendar days. Trends use `groupBy=DAY|MONTH` with DAY as the default and fill
empty buckets with zero values. Responses echo effective filters, currency,
timezone, and generation time. These are proposed implementation defaults.

Convert Manila dates into a UTC half-open range `[start of from, start of day
after to)`; do not group by server timezone. Bucket monthly values by Manila
calendar month, respecting partial months. Derive refund source from the linked
payment; filter refund method by the payout method rather than the original
payment method. Totals and breakdowns must reconcile under the same filters.

Transaction filters additionally allow `direction=ALL|IN|OUT` and
`status=ALL|ACTIVE|VOIDED` (default ALL); use `page` and
`limit` (default 20, maximum 100) with total count and pagination metadata.
Sort by movement timestamp descending, then movement kind and unique ID for
deterministic ties. Each entry includes ID, direction, positive decimal amount,
movement date, source, method, status, nullable `voidedAt`,
`includedInTotals`, internal payment/refund reference, related
payment ID/reference for refunds, and minimal booking/rental identifiers where
available. Do not expose guest contact data, private evidence, external provider
references, internal notes/reasons, or idempotency data. Existing detail routes
retain their own permissions; revenue viewing grants no extra detail access.
Voided rows retain their original amount and movement date and appear in their
original date range. Set `includedInTotals=false`; do not create an extra outgoing
movement for a payment void or an incoming movement for a refund void. Pagination
counts include all rows matching the requested status, while financial aggregates
always exclude voided rows.

## Authorization and database impact

Add explicit `revenue:read` permission. Grant it to Admin and Superadmin and
the new built-in Finance role (`FINANCE`), whose sole feature grant is
`revenue:read`. Preserve existing personal authentication/account capabilities.
Manager, Front Desk, housekeeping, guests, and unauthenticated clients receive
no new revenue grant. Use database-backed permission checks rather than role
name checks. Revenue access must not grant payment mutation or refund authority.

No new dependencies or duplicate cash ledger are expected. Cash reporting uses
existing financial models; fee settings/snapshots and completed-sales snapshots
require additive schema/migration design. Add migrations for permission/role
grants, fee persistence, and checkout sales preservation as needed, and update
foundation identity definitions without
resetting existing roles or custom grants. Review query plans and existing
indexes: payment/refund indexes currently begin with parent IDs, so global
date-range aggregation may need dedicated date/active-record indexes. Include
only indexes justified by representative test data and document any migration.

Use PostgreSQL decimal aggregation; never convert money through JavaScript
numbers. Run totals, breakdowns, and transaction count/items within a consistent
read snapshot per response. Separate HTTP requests are live reads and may see
new entries or corrections; stable sorting does not freeze pages across requests.
Use parameterized SQL if Prisma cannot express the union or Manila grouping,
and keep user-selected filters/orderings allowlisted. Do not load entire ledgers
into application memory or add scheduled reporting workers.

## Implementation sequence

1. Finalize fee snapshot/acknowledgement and completed-sales snapshot contracts,
   legacy compatibility, and checkout restrictions. Confirm DTO fields and
   reporting defaults above within the confirmed
   Finance role scope. Inspect current ledger/backfill migrations, permission patterns,
   payment/refund tests, and the canonical frontend guide.
2. Implement fixed-fee settings, guest policy disclosure/quotes/acknowledgement,
   and approved-request fee/waiver settlements using existing booking workflows.
   Align DTOs, examples, tests, migrations, and the frontend handoff.
3. Add `revenue:read` grants, revenue module, summary queries, decimal response
   contracts, and focused tests. Prove rental de-duplication and settlement
   exclusion before adding the next endpoints.
4. Add Manila daily/monthly trends and paginated unified movement history;
   verify source/method/direction filters and consistent pagination metadata.
5. Implement the separately designed completed-sales milestone, including
   checkout snapshots, refund cutoff, promised-refund clearance, rental
   correction access, and separate cancellation-fee recognition.
6. Synchronize Swagger routes/schemas/examples and the frontend integration
   guide, including cash basis, paid-versus-promised refunds, correction rules,
   access, filters, and historical restatement behavior.
7. Run verification, record actual results/blockers here, and prepare additive
   migration/deployment instructions. Implementation, deployment, provider calls,
   live database checks, commits and pushes are not authorized by this plan.

## Acceptance and verification

- Guest fees are visible before submission, explicitly acknowledged, and saved
  with the request. Settings changes cannot reprice pending requests; legacy
  requests and historical settlements remain compatible without surprise fees.
- Verify approval-only fees, rejected/withdrawn requests without charges,
  authorized/unauthorized waivers with required reasons, all amendment price
  directions, cancellation fee caps, zero-fee policies, and no cancellation debt.
- Verify fresh acknowledgement after stale/expired financial quotes, no duplicate
  fees on replay/concurrent approvals, and no double-use of refund promises.
  Ensure fee assessment does not create a receipt or completed payout.
- Summary equals matching active incoming payments minus matching active paid
  refunds. Booking/rental and method breakdowns sum back to summary totals;
  trends sum back to the requested range totals.
- Cover initial/balance/additional/rental payments, partial/multiple refunds,
  refunds in later periods, refunds after cancellation, negative net periods,
  backdated entries, payment/refund voids, and rental mirror de-duplication.
- Show voided payment/refund rows by default, with original amounts/dates and
  exclusion markers; prove that their visibility does not change financial totals.
- Distinguish period movement from cumulative net collection. Include advance
  collections and cancelled-booking money still held; subtract only completed
  payouts, and expose agreed unpaid refund obligations separately.
- For the completed-sales milestone, verify one-time checkout recognition of
  booking and rental charge values, separate retained cancellation fees, blocked
  post-checkout payouts, and pre-checkout clearance of agreed refund promises.
  Post-checkout payment/refund correction voids must change cash reports while
  leaving the saved completed-sales values unchanged.
- Pending proof or unpaid settlement contributes zero. Approved proofs count
  once by saved payment date; replays do not duplicate revenue.
- Test exact decimal arithmetic, no-data ranges, zero-filled trends, Manila
  midnight and month/year boundaries, invalid filters, bounded ranges, tied
  timestamps, and combined-list count/pagination.
- HTTP E2E tests cover authentication, allowed/denied permissions, response
  serialization, privacy, validation, and generated OpenAPI contracts.
- Normally run lint, unit tests, build, and HTTP E2E tests. Mocked tests alone
  do not establish real PostgreSQL aggregation, query performance, or snapshot
  behavior; verify those against an explicitly approved disposable database.
- Before rollout, verify required ledger migrations and Finance grants without
  a reset or demo seed. Preserve all existing financial records and grants.
  Report any incomplete backfill as a rollout blocker.
- Backend completion includes aligned source/contracts/tests/frontend handoff
  and a current implementation record. Staff frontend construction, application
  deployment, and live rollout verification remain separately tracked work.

## Next step

All three business decisions are confirmed: allow correction voids after checkout
without changing completed sales, show retained cancellation fees separately,
and recognize rental sales at the linked stay's checkout.
Fixed fees, approval-only assessment, full authorized waivers, accepted-quote
preservation, cancellation caps, and uniform amendment fees are confirmed too.
Finalize fee and completed-sales API/persistence designs alongside the cash
tracker, including the checkout refund restriction and preservation of the final
sales value.

Review this plan before implementation. Business decisions above are confirmed;
API names, pagination/range limits, and response details are proposed defaults.
The next implementation milestone should begin with the fixed-fee settings and
guest disclosure/acknowledgement workflow, followed by cash reporting and the
separately designed completed-sales milestone. Implementation remains unstarted.
