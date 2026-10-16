# Completed Backend Work — Archived 2026-10-16

Archived from `docs/plans/current.md` after the user confirmed implementation
was complete. The records below preserve their original verification and
rollout notes; they are historical context, not active work.

---

# Reservation Payment Deadline Removal

**Updated:** 2026-10-16 (Asia/Manila)
**Status:** Implemented and verified on the approved disposable database; awaiting review.

Reservation records no longer store or expose a payment deadline, and the
deadline-based expiration and staff-extension workflow has been removed.
Downpayment remains supported; customers may settle the remaining balance onsite
before checkout. The new migrations also remove the retired payment-window
setting and its index/constraint artifacts, remove the `EXPIRED` reservation
status and `expiredAt` field, and convert existing expired rows to `CANCELLED`.

Verification: Prisma generation, lint, build, 72 unit suites (778 tests), and
34 HTTP E2E suites (254 tests) passed. The disposable Neon schema has no legacy
deadline columns or index, no expired reservation column or enum value, and the
saved downpayment setting remains 50%.

---

# Package and Accommodation Deactivation Reasons

**Updated:** 2026-10-09 (Asia/Manila)
**Status:** Implemented and locally verified; awaiting review.

Require a trimmed reason of 1–1,000 characters whenever a package,
accommodation type or physical unit update requests `INACTIVE`, including the
dedicated unit deactivation workflow. Save the reason in the existing audit
record. Activation and ordinary edits retain their existing contracts. No schema
migration or dependency addition is required. Frontend dialogs must collect the
reason; implementation remains uncommitted for review.

Verification: lint and build passed; 72 unit suites (785 tests) and 34 HTTP E2E
suites (256 tests) passed. Focused reason validation and unit audit checks also
passed after the final test edits. Missing/blank/overlong reasons are rejected,
valid reasons are trimmed, and activation/ordinary edits still accept no reason.

---

# Customer Online Payments and Receiving Accounts — Implementation Plan

**Updated:** 2026-10-09 (Asia/Manila)
**Status:** Backend implemented, locally verified and committed in four logical
parts. Frontend implementation and deployment remain pending.
The earlier caching plan and its outstanding rollout gates are retained below.

## Objective

Customers view the resort's configured receiving banks/wallets and submit their
booking or remaining-balance payment proof without selecting a payment method
or destination. Staff verifies the received money and chooses the receiving
account during approval. Approval creates a classified financial record.

## Confirmed product decisions

- Classification identifies the resort's receiving bank/wallet.
- Apply the change to initial booking and remaining-balance customer submissions.
- Support bank accounts and wallets such as GCash and Maya.
- Show institution, account name, account number, optional QR image and instructions.
- Guests do not select a method or receiving account when submitting proof.
- Staff selects a configured receiving account to classify where money went.
  Only active accounts can be selected for a new approval. Inactive accounts
  remain stored for history and cannot be selected, even for older pending proofs.
- Account configuration manages customer presentation and financial labels only.
  Do not implement bank/wallet ownership verification, provider verification,
  activation verification workflows or retirement-date eligibility checks.
  The active flag is a simple availability setting enforced on selection.

## Repository findings and schema recommendation

Previously, both public proof DTOs required `method`, and approval copied the
guest classification. Public DTOs now omit it, and approval requires a receiving
account. New balance submissions require full settlement independently of method.

Receiving accounts and QR metadata now use dedicated settings models and the
existing settings permissions and media service.

Keep the `PaymentMethod` enum and required `Payment.method`: staff-recorded
payments, walk-ins, rentals, refunds and revenue reporting use these categories.
A bank/wallet name is separate from its payment category. Do not remove the
shared method fields or replace them with bank names.

Make `BookingPaymentRequest.method` and `PaymentSubmission.method` nullable.
New customer submissions store null until review. Existing values remain as
historical submissions; they are not automatically treated as verified receiving
accounts. On approval, save the staff-derived method and link the resulting
payment. Rejection does not invent a classification.

## Receiving account design

Manage a dedicated `ResortPaymentAccount` collection from Resort Settings;
use typed records rather than a JSON list inside the singleton settings row.

Implemented fields: UUID, institution name, category (`BANK_TRANSFER` or `E_WALLET`),
account holder name, account number as a string, optional instructions, display
order, active status (`isActive`), creation/update times, and optional
QR image ownership/metadata. Multiple accounts at one institution are allowed.
Do not seed real account numbers, QR images or credentials.

Staff management uses `settings:read` / `settings:update`; existing payment
review permissions authorize selecting an account for approval. Public reads
return only active accounts and intended customer-facing details, ordered
consistently. Payment account numbers and QR images are intentionally public
payment instructions; internal storage identifiers remain private.

Allow staff to edit account details and mark accounts active/inactive through
audited actions. Snapshot details on each approved payment so later account
edits do not rewrite financial history. Inactive accounts disappear from public
instructions and new approval choices, but remain in settings/history. No separate
visibility flag, retirement intervals, identity replacement workflow or external
account verification is needed. Preserve records rather than hard-deleting them.

Reuse existing validated image upload/storage behavior. QR images are public
instructions; proof images remain private. Support optional QR upload,
replacement and removal, including cleanup after upload/persistence failures.
Ensure delivered image transformations preserve QR readability. No new runtime
dependency is expected; disclose any dependency need before adding it.

## Implemented API contracts

Routes follow the existing controller conventions:

| Route | Purpose |
| --- | --- |
| `GET /api/v1/public/payment-accounts` | Active banks/wallets and public payment instructions |
| `GET /api/v1/settings/payment-accounts` | Staff management list including inactive historical accounts |
| `POST /api/v1/settings/payment-accounts` | Create an account |
| `PATCH /api/v1/settings/payment-accounts/:id` | Edit account details or active status |
| `POST /api/v1/settings/payment-accounts/:id/qr` | Upload or replace the optional QR image |
| `DELETE /api/v1/settings/payment-accounts/:id/qr` | Remove the QR image |

Remove `method` from the final public submission contracts; do not add a guest
`paymentAccountId`. Keep existing contact, quote, amount, payment option,
idempotency, proof and other booking fields. Require a nonblank
`externalReference` for all new customer online submissions. This retains the
existing online-payment requirement after removing the cash branch.

Both staff approval routes receive `{ paymentAccountId: UUID }`. Resolve the
stored account and require it to be active under the approval transaction,
derive its category server-side, and
save `Payment.method`, `Payment.receivingAccountId`, and a typed immutable
account snapshot (institution, category, account holder and account number).
QR image and mutable instructions are not needed in the financial snapshot.
Historical payments may have null account/snapshot; do not fabricate bank data.
Staff details expose the reviewer-selected classification; public proof lookups support a
null method while awaiting review and do not expose unnecessary account data.

## Review, concurrency and financial rules

- Retain proof validation, transaction-reference validation, staff verification,
  prices, decimal strings, inventory holds, booking snapshots and reconciliation.
- Require full current outstanding balance for new customer balance proofs at
  submission and approval, independently of the nullable method. Preserve
  legacy pending-cash behavior only where explicitly needed for older rows;
  all newly submitted customer proofs are online.
- Serialize account deactivation with approval so a new classification can only
  use an active account. Save a consistent account snapshot in the transaction.
  Reject inactive selections server-side, including stale frontend choices; leave
  the request pending without creating a payment or booking.
- Resolving a stored UUID and validating request structure are ordinary data
  integrity checks; they do not verify a bank account or its ownership.
- A retry of an already approved request with the same account returns the
  original result even if the account has since become inactive. Handle completed
  retries before checking current account status. A different account conflicts
  and does not modify the
  ledger. Legacy approved rows without an account remain historical and cannot
  acquire a classification through an approval retry.
- Require the account on both approval paths, including existing pending rows.
  Missing classification or a nonexistent/inactive account ID leaves the request pending
  and creates no reservation/payment. Staff still reviews payment proof as before;
  selecting an account adds only a financial classification.
- Record reviewer, account identity and classification through existing audit
  conventions; exclude account numbers, proof URLs and provider identifiers
  from audit/notification payloads. Retain append-only financial history.

## Customer presentation

Active status controls customer instructions and new staff classification choices.
An empty public list displays a payment-instructions-unavailable state. It does
not introduce an account-availability check into booking/payment-proof intake.
Whether the customer UI prevents starting the payment step in that empty state
remains a presentation decision to confirm. Existing paid customers must retain
access to proof submission. Reviewers may select only active accounts, regardless
of submission date. Previous payments retain their selected account and snapshot
after deactivation; no automatic reassignment occurs.

## Implementation sequence

1. **Schema and compatibility:** add receiving accounts, QR metadata, nullable
   submission methods and optional payment account/snapshot fields. Preserve all
   existing data and constraints; inspect custom SQL checks before migration.
2. **Settings and public instructions:** implement account management, media
   lifecycle, permissions and public projection using existing feature patterns.
3. **Customer submission:** remove guest classification, require online reference,
   preserve exact balance rules and update idempotency normalization. Ensure retries
   of pre-release requests still resolve safely without losing or duplicating proof.
4. **Staff approval:** add account bodies to both routes, stored-account resolution,
   immutable financial snapshots, retry conflicts and historical handling.
5. **Frontend handoff and rollout:** synchronize schemas, examples and the frontend
   integration guide. Customer UI lists destinations and omits method selection;
   staff UI requires an active receiving account before approving. Inactive
   accounts remain visible in management/history only. Frontend implementation
   is separate from this backend repo.
6. **Verification:** run Prisma generation, lint, unit tests, build and HTTP E2E.
   Exercise migration/data preservation and concurrency only against an explicitly
   approved disposable development/test database. Record proof and remaining
   frontend/deployment gates in this document.

## Compatibility and release gates

Use an additive migration first; preserve historical required ledger methods.
Changing nullable responses, removing public method fields and requiring staff
approval bodies needs a coordinated backend/customer/admin release. Use a coordinated cutover: obsolete public method inputs are rejected by strict
DTOs. Update both frontends before enabling the new workflow; unchanged admin
clients cannot supply the required approval body.

Fingerprint compatibility needs explicit verification for existing pending and
approved submissions: omitting the newly removed field must not create duplicate
payments or silently reinterpret an existing idempotency key. Preserve original
fingerprints and version normalization if required by inspected existing behavior.

Enter account details and QR images through authorized staff controls before
publishing customer instructions; no bank/provider verification workflow is added. Migration/deployment and real provider checks
require a confirmed target. Disposable PostgreSQL verification was approved and completed. Production
migration and real provider checks remain pending.

Rolling back application code after null-method submissions exist requires a
compatible reader/reviewer; old code assumes non-null methods. Pause new intake
if necessary and deploy a compatible corrective release. Do not backfill guessed
methods or drop new financial snapshots to make an old release run.

## Acceptance conditions

- Initial booking and remaining-balance forms submit successfully without method
  or destination selection, while requiring valid proof and online reference.
- Full outstanding balance validation remains authoritative under concurrent
  submissions/approvals; booking holds and reconciliation behavior remain intact.
- Public instructions include only active accounts and intended display data;
  settings mutations are authorized and audited, and optional QR lifecycle works.
- Both approval paths require a stored account selection and atomically persist
  the selected category, receiving account and immutable financial snapshot.
  Inactive accounts cannot be selected for new approvals, including through stale
  client requests. Deactivation does not block identical completed approval retries.
- Approval retries cannot create duplicates or change an approved classification.
- Account edits, QR updates and deactivation do not rewrite payment history.
  Inactive records remain available in history. No bank/provider verification
  or retirement-date eligibility workflow is introduced.
- Historical payments remain readable without invented receiving-account data;
  other payment/refund workflows and existing method-based reports still work.
- Runtime DTOs, Swagger, Prisma/migrations, focused tests and frontend handoff agree.

## Implementation and verification record

Completed the schema/migration, settings management, public active-account list,
optional QR lifecycle, customer proof contract, both staff approval paths,
immutable ledger snapshots, financial response projections and frontend handoff.
No dependencies were added. Historical methods and amounts remain unchanged;
legacy idempotency fingerprints are recognized without trusting old classifications.
Refund outflows do not inherit the original receiving account as a destination.

Disposable PostgreSQL testing found two existing full-payment-only constraints
that rejected the already supported downpayment workflow. This migration updates
`booking_payment_requests_amounts_check` to use the saved required initial amount
and removes the retired booking payment-timing and payment-window columns.
Downpayment remains supported; any remaining balance is settled onsite before
checkout. Full-payment rules remain intact. The migration is transactional.

Verification completed on 2026-10-09:

- Prisma client generation, lint and application build passed.
- Unit tests: 71 suites, 780 tests passed.
- HTTP E2E: 34 suites, 251 tests passed (unrestricted execution was needed for
  local test sockets).
- Disposable PostgreSQL: 9 tests passed, covering old data preservation,
  repeat migration deployment, initial/downpayment/balance approval races,
  account deactivation races, snapshots, QR changes, actual refund projections
  and audit-failure rollback.
- Migration/schema comparison introduced no additional drift. Three pre-existing
  raw-SQL foreign keys absent from the Prisma model remain unchanged
  (`booking_changes.actor_user_id`, `booking_revisions.actor_user_id`, and
  `notification_email_deliveries.reviewer_user_id`).
- PostgreSQL verification reused an existing external Prisma adapter. Its driver
  emitted a query concurrency deprecation warning; all assertions passed.
- `git diff --check` passed. No production database or Cloudinary asset was changed.

The repeatable database check is `node --test tests/payment-accounts.test.mjs`.
It requires explicit `PAYMENT_ACCOUNTS_TEST_CONTAINER` identifying a disposable
container labelled `codex.payment-accounts-test=true`, and
`PAYMENT_ACCOUNTS_TEST_PG_ADAPTER_PATH` pointing to an existing Prisma 7 adapter.
It creates isolated databases inside that container; never target production.

## Review and remaining rollout gates

User review comes before staging or committing. After approval, commit cohesive
parts covering schema/settings, payment submission/review, financial projections,
and verification/documentation, respecting their dependencies.

Customer and staff frontend implementation, account entry, real QR readability,
coordinated deployment and deployed verification remain pending. The public list
can be empty without blocking backend proof intake. Customer empty-state navigation
is a frontend presentation decision; existing paid customers must retain proof
submission access. Only active accounts are selectable for all new approvals.

---

## Application Caching — Implementation Plan

**Updated:** 2026-10-06
**Status:** Initial caching scope implemented and locally verified.
Managed provider selection and deployed verification remain pending.

### Implementation and verification record

Implemented `CatalogCacheModule`, `CatalogCacheService` and `RedisCacheStore`;
public response caching and post-commit invalidation now cover the initial
scope and its mutation dependencies. Configuration is validated and disabled
by default in local/production templates and the Render blueprint. Runtime
uses `redis@^6.3.0`; the PostgreSQL adapter used for isolated verification is
installed outside the repository and is not a runtime dependency.

Redis population checks the generation atomically and uses server-clock
absolute expiry. Miss coalescing, entry/payload/in-flight bounds, schema
validation, connection deadlines, reconnect and database fallback are
implemented. A stalled-server test exposed that the client's abort signal
alone did not bound sent commands; an explicit deadline now closes the stalled
connection and schedules recovery.

Local verification uses Node 24.21.0. Lint, build and 749 unit tests across
70 suites passed; all 242 HTTP tests across 33 suites passed. All 13 isolated
Redis/PostgreSQL integration checks passed. Coverage exercises two instances,
expiry, generation eviction, delayed writes, timeouts/reconnect, real service
mutations, generated units, galleries, rollback, DTOs and warm HTTP guards.
All 45 existing migrations were applied only to the labelled disposable test
database. No application schema migration was added.

Controlled package-list benchmark, 30 reads per mode with generated fixtures:

| Mode | Median service latency | p95 service latency | Emitted SQL calls |
| --- | --- | --- | --- |
| Uncached | 3.80 ms | 4.89 ms | 240 |
| Cold cache | 4.92 ms | 10.14 ms | 240 |
| Warm cache | 0.36 ms | 0.50 ms | 0 |

Acceptance is demonstrated by zero catalog SQL on warm reads, unchanged public
schemas, correct mutation/rollback behavior and bounded outage fallback. The
cold cache adds overhead; production benefit depends on hit rate and Redis
network distance. The recorded final run overlapped lint; local timings vary
with CPU load. These measurements exclude production HTTP, Render startup
and Neon wake-up latency. Managed provider/region/budget selection and deployed
latency/ACL/TLS checks remain pending at the user's request.

See [cache operations and repeatable verification](../../guides/catalog-cache.md)
and [frontend freshness notes](../../frontend-integration-guide.md).

Verification notes: the first unit run overlapped Prisma generation and was
rerun successfully after generation finished. Node 24 HTTP tests initially
hit sandbox `listen EPERM`; the authorized unsandboxed rerun passed. A
supplementary full-project `tsc --noEmit` reported existing test-fixture typing
issues (including omitted DTO defaults and mock delegate types); production
build, lint and Jest checks pass. The temporary local PostgreSQL adapter emits
a query-concurrency deprecation warning during Prisma's transaction-array
reads; this is isolated test-driver output, not a production Neon check.

### Objective and selected decisions

Reduce repeated public catalog database reads and browsing latency while
preserving authoritative booking, inventory, financial and security checks.

User decisions:

- The backend runs one instance for now.
- Use managed Redis; plan for a Redis client dependency.
- Public catalog changes may remain stale for at most 60 seconds when
  invalidation fails. Successful edits normally invalidate immediately.

Use service-level cache-aside reads of public response DTOs. Redis remains
optional infrastructure: cache failures fall back to PostgreSQL. Begin with
public packages, accommodation types and booking extras. Measure benefit before
expanding scope. The user authorized implementation and disposable local PostgreSQL
verification on 2026-10-06. Managed provider selection remains pending; no
external service has been provisioned.

### Repository evidence

Before this milestone there was no application data cache or Redis dependency.
The implementation now uses `redis@^6.3.0` and an injectable catalog cache.
`ConfigModule`'s `cache: true` caches environment access only. `render.yaml`
declares one free Render web service; live configuration was not inspected.

`PackagesService.findPublic()` reads paginated rows and counts in a transaction;
`findPublicBySlug()` includes nested accommodation details and galleries.
`AccommodationsService.listPublicTypes()` depends on active physical units,
amenities and galleries. `BookingExtrasService.findPublic()` filters active
extras by package type. These are reusable reads with identifiable mutations.

`SettingsService.get(database)` supports transaction clients and supplies
booking/rental policy. Revenue reads use repeatable-read snapshots and enforce
rental ledger backfill readiness. Preserve these authoritative read paths.
Controlled measurements now use generated catalog fixtures in labelled local
PostgreSQL/Redis containers. Production traffic and latency remain unmeasured.

### Initial scope and dependency map

| Cached response | Key inputs | Invalidate after successful database commit |
| --- | --- | --- |
| Public package list | Validated type, page, limit | Package creation/update; accommodation type changes affecting nested data or package visibility; package and accommodation gallery changes |
| Public package by slug | Validated slug | Same package family invalidation, covering old and new slugs |
| Public accommodation types | One catalog key | Type creation/update; physical unit creation/update/deletion/deactivation/reactivation; amenity edits; accommodation gallery changes |
| Public booking extras | Validated package type | Extra creation/update, including status and applicable types |

Audit every mutation entry point before adding hooks, including automatic unit
creation and unit-deactivation workflows. Gallery invalidation covers uploads,
metadata, cover selection, reorder and deletion. Confirm dependencies from
actual response mapping rather than assuming every catalog shares settings.

Seeds, maintenance scripts and direct SQL bypass service hooks. Document cache
disabling/invalidation for such operations; missed invalidation still observes
the 60-second bound.

Cache mapped public DTOs only, retaining decimal strings, ISO timestamps and
existing response schemas. Successful empty lists may be cached. Do not cache
exceptions or arbitrary missing slugs in the first release.

### Correctness boundaries

Keep availability, quotes, payment-request submission/approval, walk-ins,
amendments, occupancy, check-in/out, rental stock/debt and reservation balances
on authoritative database reads. Cached catalog prices are browsing values;
submission continues to recheck current price and configuration transactionally.

Exclude sessions, permissions, account status, OTPs, management tokens, public
booking/payment lookups, guest data, HRIS, notifications, audit records,
private evidence links and operational staff lists. Existing guards,
throttling and serialization must execute on every request.

Do not introduce a global response cache interceptor, browser/CDN cache,
Redis-backed throttling or queue changes in this milestone. Each would require
its own scope and consistency decisions.

### Technical design

1. Add a small injectable cache service in shared infrastructure with a Redis
   adapter and a disabled mode. Prefer one maintained Redis client directly;
   verify current compatibility before selecting versions. Notify the user of
   the exact dependency addition before installing it. Avoid unnecessary cache
   frameworks and local second-level caching.
2. Namespace keys by application, environment and response schema version.
   Normalize inputs using validated DTO defaults. Cache only bounded payloads;
   cap key growth and Redis memory with an appropriate eviction policy.
3. Use a maximum 60-second TTL, with any jitter shortening that limit. Measure
   expiry from the source read start or skip caching a slow result so an old
   in-flight read cannot extend the staleness window. Do not serve expired data
   during an outage.
4. Coalesce simultaneous misses per key within each process. Clean up failed
   loaders. Cross-instance duplicate reads are initially acceptable; add
   distributed miss locks only if measurements justify them.
5. Use family generation tokens to invalidate all list/detail variants. Reads
   capture a token before loading and populate only that generation. New reads
   use the current token, preventing a delayed old load from repopulating the
   current catalog. Use collision-resistant tokens and safe initialization so
   eviction of a generation key cannot resurrect an earlier namespace.
6. Run invalidation after transaction resolution, never inside a transaction
   that may roll back. Failed database/audit writes do not publish cache changes.
   Cache invalidation failure must not turn a committed mutation into an HTTP
   failure: log it and accept the agreed TTL bound. Test recovery after Redis
   reconnects and process failure between commit and invalidation.
7. Validate cached payloads against existing public schemas; malformed or
   incompatible entries become misses. Preserve normal errors from the loader
   and protect cached values from caller mutation.
8. Bound command timeouts and retries, disable unbounded offline command queues,
   and bypass Redis promptly on error. A cache outage must not fail readiness
   when PostgreSQL is available. Avoid recording credentials or raw key values.
9. Use one managed Redis connection per process, TLS, restricted credentials,
   graceful shutdown, bounded memory and isolated test namespaces. Store secrets
   outside the repository. No Prisma migration is expected for this scope.

Invalidation is best effort across PostgreSQL and Redis; a crash between commit
and invalidation is covered by TTL. Immediate visibility during every failure
is not promised. A durable invalidation outbox is unnecessary for the selected
60-second requirement.

### Implementation sequence

#### 1. Baseline and infrastructure choice — local baseline complete; provider pending

Capture representative catalog response latency, database call counts and
payload size against an explicitly approved development/test environment.
Compare repeated requests and distinguish cache effects from Render startup
and Neon wake-up latency. Inspect query plans if source reads remain slow.

Select the managed Redis provider, region and acceptable cost. Prefer a region
close to the backend. Confirm deployment restrictions, TLS support, memory and
connection limits before provisioning. Provider and budget are still open;
this planning task creates no external service.

Acceptance: record baseline, provider configuration and exact dependencies
before runtime implementation. Record measurable rollout targets from the
baseline rather than inventing latency promises.

#### 2. Cache foundation and public packages — implemented

Add validated optional cache configuration to environment schemas and
`.env.example`, including enable flag, secret connection URL, namespace,
timeout and bounded limits. Keep caching disabled by default. Integrate public
package reads and every required package/accommodation/gallery mutation hook.

Acceptance: warm repeated requests avoid catalog database calls; disabled and
outage modes return the existing validated responses; edits invalidate all
list/detail variants, including slug changes. Transactional booking code
continues to bypass cache.

#### 3. Public accommodation types and booking extras — implemented

Integrate the remaining public targets and their dependency hooks, covering
active unit counts/visibility, amenities, galleries and extra package types.

Acceptance: all dependent edits refresh public responses, failed transactions
do not invalidate, and delayed reads cannot restore a superseded generation.

#### 4. Verification and controlled rollout — local proof complete; deployment pending

Run lint, unit tests, build and HTTP E2E tests. Add focused proof for hits/misses,
expiry, disabled mode, malformed values, cache outage/reconnect, empty lists,
committed versus rolled-back mutations, nested dependency invalidation,
in-flight races, bounded growth and unchanged decimal-string schemas.

Exercise two cache-service/API instances against disposable Redis to verify
shared invalidation without changing current hosting topology. Real database
or provider checks require an explicitly approved test environment. Do not run
reset/seeding against production.

Record hits, misses, bypasses, errors, invalidations and cache/loader timings
using existing logging and bounded labels. Avoid raw slugs, identifiers and
secrets in operational telemetry. Compare warm latency and database reads with
the baseline; record outage overhead and cold-read overhead too. Verify guards,
throttling and authoritative booking validation still execute with warm caches.

Update the frontend guide with catalog freshness and checkout revalidation.
Document configuration, invalidation maintenance and rollout checks. Confirm
Swagger response schemas remain unchanged. Enable only after verification and
separate deployment authorization. Roll back by disabling caching; business
records remain in PostgreSQL. Record local, isolated and deployed evidence
separately in this document.

### Later candidates requiring separate evidence

- Staff settings display: consider caching `SettingsService.findOne()` only
  if repeated UI reads warrant it. Preserve `get()` and transaction reads.
- Revenue summaries/trends: inspect SQL and query plans first, then agree on
  freshness and map payment/refund/void/check-out/backfill invalidation. Retain
  permission and backfill checks, original `generatedAt` on hits and Manila date
  boundaries. Financial transaction lists remain outside the initial scope.
- Staff catalog/reference lists: consider only after measuring benefit and
  specifying access scope and complete invalidation dependencies.

### Previous work and outstanding rollout

Revenue, sales and guest fees are implemented locally; evidence remains in
[the completed milestone](./2026-10-05-revenue-sales-guest-fees.md).
Backend/frontend rollout, rental backfill checks, effective Finance grants,
historical refund obligations and representative report query plans remain
separate outstanding work. Preserve the legacy missing-sales-snapshot count.

On 2026-10-15, the authorized disposable Neon database was reset and reseeded.
All 58 application tables were populated, every enum/status coverage check
passed, and all four demo rental payments were linked to canonical ledger
payments. The four RevenueService read paths completed successfully with zero
missing rental ledger links. This is disposable-database evidence, not a
production rollout check.

The submission-only payment-evidence ownership migration was recovered on the
user-authorized development/test Neon database; all 45 migrations applied and
read-only reservation/payment-submission service/schema checks passed. See
[recovery evidence](../../database-recovery/booking-changes-owner-check.md).
Authenticated frontend HTTP verification and production rollout remain
unverified. Caching planning does not complete those rollout gates.
