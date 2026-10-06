# Public catalog cache

The optional Redis cache covers public package lists/details, accommodation
types and booking extras. Set `CACHE_ENABLED=false` to bypass it. PostgreSQL
remains authoritative for booking submission, quotes, availability, inventory,
financial records and access control. No database migration is required.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CACHE_ENABLED` | `false` | Enable public catalog caching |
| `CACHE_REDIS_URL` | unset | Server-only Redis URL; production requires `rediss://` |
| `CACHE_NAMESPACE` | `munimuni` | Deployment namespace, 1–64 letters/numbers/underscores/hyphens |
| `CACHE_TIMEOUT_MS` | `200` | Cache command/connect deadline, 10–1000 ms |
| `CACHE_MAX_ENTRIES` | `1000` | Shared entry-index capacity, 1–10000 |
| `CACHE_MAX_PAYLOAD_BYTES` | `262144` | Maximum cached DTO size, 1024–1048576 bytes |
| `CACHE_MAX_IN_FLIGHT` | `100` | Maximum tracked concurrent loaders per process, 1–1000 |

Keys include environment, namespace and response version `v1`. Use different
namespaces for independent deployments sharing one Redis service. Bump the
response version when a deployment changes cached response semantics. One
Redis connection is used per process; no local second-level cache is retained.

Select a managed, standalone Redis-compatible service close to the backend.
It must support authenticated TLS, `EVAL`, Redis `TIME`, `SET PXAT`, `MSET`,
`GET`, `DEL`, `ZADD`, `ZCARD`, `ZPOPMIN`, `ZREMRANGEBYSCORE` and `PEXPIRE`.
Use Redis 7 or newer; Redis 7 was tested locally. Configure a restricted ACL for
this application's key prefix and the listed commands, plus the client's
connection handshake commands. Verify that ACL on the chosen provider before
enabling caching. This implementation uses the standalone Redis client,
not Redis Cluster discovery or an HTTP-only Redis API.

Set a provider memory limit and an eviction policy such as `allkeys-lru`.
The application limits entries through a shared sorted index; if memory pressure
evicts that index, existing values can remain until their TTL expires. The
provider memory limit is the final memory bound. Three generation keys and the
entry index are additional overhead; old generations' entries expire naturally.
Avoid sharing this eviction-oriented database with durable queues or sessions.

## Freshness and failures

Successful staff catalog/gallery edits replace the affected family generation
after the database transaction commits. Accommodation changes refresh nested
package details when required. Unit lifecycle and automatic provisioning refresh
accommodation counts/visibility. Cache invalidation failure does not undo a
committed edit or make its HTTP response fail.

Entries expire within 60 seconds of the Redis read preceding the database load.
Redis applies an absolute expiry and checks the captured generation atomically
when populating an entry. Slow loads and delayed writes cannot extend expiry
or restore an invalidated generation. A crash between commit and invalidation,
failed invalidation, or a direct database edit may leave browsing data stale
within this window. Requests already reading an older response may finish
concurrently with a write.

Disconnected Redis, stalled commands and malformed payloads fall back to normal
database loaders. Expired data is never served as outage fallback. A stalled
command closes its connection at the configured deadline, then reconnects;
commands are not queued during disconnection. Cache startup is asynchronous and
cache failure does not change database readiness. A warm cache read adds one
Redis operation; a populated miss adds a read and a write. Each operation has
its own deadline.

Debug logs use `event=catalog_cache`, bounded `family`/`outcome` fields and
`durationMs`. They record hits, misses, coalescing, bypasses, invalid payloads,
source loads and errors. Connection warnings are rate limited; failed
invalidation is logged as `catalog_cache_invalidation_failed`. Raw Redis URLs,
keys, slugs and cached payloads are excluded from these cache events. Enable
appropriate debug log capture temporarily to evaluate hit rates and timings.

## Maintenance and rollout

Before seed/reset/direct-SQL catalog work, disable caching on every instance and
allow in-flight operations to finish. After maintenance, change
`CACHE_NAMESPACE` to a fresh value before re-enabling to guarantee cold reads,
or wait 60 seconds after the last catalog change before re-enabling. Old entries
expire naturally. Do not use `FLUSHDB` on a shared provider.

For release, select provider/region/budget, configure TLS/ACL/memory limits,
verify connectivity and failure fallback, and compare representative cold/warm
HTTP latency and database reads. Keep `CACHE_ENABLED=false` until these checks
pass. The checked-in Render blueprint starts with caching disabled; add the
secret connection URL through the host's secret configuration when ready.

Rollback by setting `CACHE_ENABLED=false` and restarting all instances. No
business data is stored exclusively in Redis. Provider provisioning and
production enablement require separate authorization.

## Repeatable isolated verification

Use labelled disposable containers only. The test runner rejects unlabelled
containers and non-loopback ports, derives its connection URLs from Docker, and
uses the dedicated `catalog_test` database. It applies migrations and replaces
only generated catalog fixtures there; it rejects a database with reservations.
Never supply a development or production export.

```sh
docker run --rm -d --name munimuni-catalog-cache-test-20261006 --label codex.catalog-cache-test=true -p 127.0.0.1::6379 redis:7-alpine redis-server --maxmemory 32mb --maxmemory-policy allkeys-lru --save '' --appendonly no
docker run --rm -d --name munimuni-catalog-postgres-test-20261006 --label codex.catalog-cache-test=true -e POSTGRES_PASSWORD=catalog-test-only -e POSTGRES_DB=catalog_test -p 127.0.0.1::5432 postgres:17
npm install --prefix /private/tmp/munimuni-catalog-cache-tools @prisma/adapter-pg@7.9.1 --ignore-scripts
CACHE_TEST_PG_ADAPTER_PATH=/private/tmp/munimuni-catalog-cache-tools/node_modules/@prisma/adapter-pg npm run test:cache
docker stop munimuni-catalog-cache-test-20261006 munimuni-catalog-postgres-test-20261006
```

The PostgreSQL adapter is installed outside the repository solely for tests;
production still uses the existing Neon adapter. Alternate labelled container
names may be supplied with `CACHE_TEST_REDIS_CONTAINER` and
`CACHE_TEST_PG_CONTAINER`. Run with a supported Node 22–24 runtime.

The runner tests two independent cache instances, generation eviction,
late writes, absolute expiration, capacity, malformed data, stalled commands,
reconnection, real catalog mutations and rollback, warm HTTP serialization,
permissions and throttling. It prints a controlled PostgreSQL/Redis service
benchmark with SQL call counts and uncached/cold/warm p50/p95 timing. These local
service timings exclude production HTTP/network, Render startup and Neon latency.

Client connection behavior reference:
[Redis Node.js connection documentation](https://redis.io/docs/latest/develop/clients/nodejs/connect/).
