# Application Caching — Implementation Plan

**Updated:** 2026-10-06
**Status:** Initial caching scope implemented and locally verified.
Managed provider selection and deployed verification remain pending.

## Implementation and verification record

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

See [cache operations and repeatable verification](../guides/catalog-cache.md)
and [frontend freshness notes](../frontend-integration-guide.md).

Verification notes: the first unit run overlapped Prisma generation and was
rerun successfully after generation finished. Node 24 HTTP tests initially
hit sandbox `listen EPERM`; the authorized unsandboxed rerun passed. A
supplementary full-project `tsc --noEmit` reported existing test-fixture typing
issues (including omitted DTO defaults and mock delegate types); production
build, lint and Jest checks pass. The temporary local PostgreSQL adapter emits
a query-concurrency deprecation warning during Prisma's transaction-array
reads; this is isolated test-driver output, not a production Neon check.

## Objective and selected decisions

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

## Repository evidence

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

## Initial scope and dependency map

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

## Correctness boundaries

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

## Technical design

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

## Implementation sequence

### 1. Baseline and infrastructure choice — local baseline complete; provider pending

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

### 2. Cache foundation and public packages — implemented

Add validated optional cache configuration to environment schemas and
`.env.example`, including enable flag, secret connection URL, namespace,
timeout and bounded limits. Keep caching disabled by default. Integrate public
package reads and every required package/accommodation/gallery mutation hook.

Acceptance: warm repeated requests avoid catalog database calls; disabled and
outage modes return the existing validated responses; edits invalidate all
list/detail variants, including slug changes. Transactional booking code
continues to bypass cache.

### 3. Public accommodation types and booking extras — implemented

Integrate the remaining public targets and their dependency hooks, covering
active unit counts/visibility, amenities, galleries and extra package types.

Acceptance: all dependent edits refresh public responses, failed transactions
do not invalidate, and delayed reads cannot restore a superseded generation.

### 4. Verification and controlled rollout — local proof complete; deployment pending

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

## Later candidates requiring separate evidence

- Staff settings display: consider caching `SettingsService.findOne()` only
  if repeated UI reads warrant it. Preserve `get()` and transaction reads.
- Revenue summaries/trends: inspect SQL and query plans first, then agree on
  freshness and map payment/refund/void/check-out/backfill invalidation. Retain
  permission and backfill checks, original `generatedAt` on hits and Manila date
  boundaries. Financial transaction lists remain outside the initial scope.
- Staff catalog/reference lists: consider only after measuring benefit and
  specifying access scope and complete invalidation dependencies.

## Previous work and outstanding rollout

Revenue, sales and guest fees are implemented locally; evidence remains in
[the completed milestone](./archives/2026-10-05-revenue-sales-guest-fees.md).
Backend/frontend rollout, rental backfill checks, effective Finance grants,
historical refund obligations and representative report query plans remain
separate outstanding work. Preserve the legacy missing-sales-snapshot count.

The submission-only payment-evidence ownership migration was recovered on the
user-authorized development/test Neon database; all 45 migrations applied and
read-only reservation/payment-submission service/schema checks passed. See
[recovery evidence](../database-recovery/booking-changes-owner-check.md).
Authenticated frontend HTTP verification and production rollout remain
unverified. Caching planning does not complete those rollout gates.
