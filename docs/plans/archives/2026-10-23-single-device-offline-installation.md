# Current Plan

## Single-device offline installation

Local email previews embed the bundled logo to avoid remote-image access failures.
Delivered emails retain the public HTTPS logo URL, whose availability needs
separate verification before sending.

The completed guest transactional email implementation is recorded at
[2026-10-23-guest-transactional-emails.md](./archives/2026-10-23-guest-transactional-emails.md).
See the [email guide](../guides/transactional-emails.md) for local previews and
the outstanding browser/inbox-client verification limits.
Email-reference prefill is also implemented locally with the paired booking
frontend; deploy that frontend before the backend link change. No migration is required.
New confirmation emails snapshot the guest name/count, booked dates and saved
times, accommodation type/quantity (or package), recorded payment and balance
in their existing delivery body (V4). A compact visit guide links directions
and resort policies; changes/cancellations are directed to the resort team.
Approval and staff-checkout confirmation enqueue happens after the initial
payment is recorded, within the same transaction. No migration is required.
Confirmation dates/times omit the "(Philippine time)" suffix, and accommodation
rows omit assigned unit names/codes. Already queued snapshots remain unchanged.

The completed housekeeping material in-use and consumption work is archived at
[2026-10-18-housekeeping-material-in-use-tracking.md](./archives/2026-10-18-housekeeping-material-in-use-tracking.md).
Date: 2026-10-23

Status: Milestones 1–5 implementation is complete. Local Docker packaging,
repeat initialization, retained-volume restart, role-independent backup/restore,
public image delivery, and authorized private-proof restoration have passed on
macOS ARM64. Browser rendering, physically disconnected operation, Windows
Docker Desktop, and AMD64 verification remain open. This document records scope
and evidence, not proof of universal offline readiness.

### Objective and agreed scope

Run the customer frontend, staff frontend, API, PostgreSQL, and media storage on
one Windows or macOS device using Docker. After initial preparation, normal
startup and required resort workflows must work without internet access.

- The installation is independent of the online system. No synchronization,
  shared inventory, cloud fallback, or reconciliation is included.
- First installation starts without customer or operational records. Initialize
  only required reference data, settings, permissions, roles, and a securely
  configured administrator. Do not create demo accounts or fixtures.
- If local data already exists, retain it. Restarting, rebuilding, or updating
  must never reset the database or uploaded files.
- Both frontends run locally. Their API URLs alone are not sufficient evidence
  that all frontend assets and workflows work offline.
- Email features may be disabled. Normal staff authentication remains available.
- Developer commands are acceptable. A desktop launcher is future scope.
- Initial image downloads and builds may require internet. Installation on a
  never-connected device and image export/import packaging are future scope.

### Current evidence and gaps

- `src/prisma/prisma.service.ts` and `prisma/seed.ts` now share explicit Neon or
  standard PostgreSQL adapter selection. Existing test-reset and synthetic
  concurrency scripts retain their Neon-specific paths; they are not local
  startup commands. Live local migration and repeat-initialization verification
  passed against the Docker PostgreSQL service.
- `src/media/media.module.ts` now selects Cloudinary or local media explicitly.
  Local public images and signed private proofs use separate persistent storage
  directories; Docker volume wiring is verified, while browser rendering remains
  open.
- Media environment validation is provider-specific. Cloudinary remains the
  default, while local storage requires a directory, API origin, and dedicated
  signing key.
- Password recovery, booking-management codes, and notification delivery call
  Resend. Their disabled behavior must be explicit and consistent.
- Catalog caching falls back to database loaders. It is not an offline data
  store; Redis is unnecessary for this installation.
- `compose.test.yaml` uses temporary PostgreSQL storage. Keep it test-only;
  create a separate persistent local deployment configuration.
- There is no active implementation plan to archive. The prior completed work
  remains in the [plan archives](./archives/README.md).

### Configuration approach

Use explicit provider selection and a dedicated local Compose/environment
example instead of a broad `OFFLINE=true` switch. Proposed settings:

```dotenv
DATABASE_PROVIDER=postgres
MEDIA_PROVIDER=local
EMAIL_PROVIDER=disabled
CACHE_ENABLED=false
```

`DATABASE_PROVIDER` is implemented, defaulting to `neon` when absent.
`CACHE_ENABLED=false` already exists. `MEDIA_PROVIDER` is implemented, defaulting
to `cloudinary` when absent; `EMAIL_PROVIDER` is implemented, defaulting to
`resend` when absent.
Preserve existing online deployment
behavior when new settings are absent. Keep existing feature flags aligned with
email selection and reject contradictory combinations clearly.

Provide a configurable local media directory and local public/API origins.
Do not silently switch providers after a failure. An unreachable database or
unwritable media volume must produce a useful failure without losing data.

### Implementation milestones

#### 1. Provider configuration and local PostgreSQL

- Inspect runtime, seed, script, and test adapter construction. Reuse a shared
  selection mechanism where appropriate without unrelated refactoring.
- Add standard PostgreSQL support while retaining the Neon deployment path.
- Identify exact dependency additions, including the Prisma PostgreSQL adapter
  and any required driver/types, and notify the user before changing package or
  lockfiles. No dependency additions are approved by this planning document.
- Apply existing migrations with `prisma migrate deploy` against the local
  database. Inspect extension requirements and verify the selected image supports
  all migrations and database constraints.
- Reuse foundation/bootstrap seeding after checking repeat-run behavior. Existing
  administrator credentials and operational data must not be overwritten on
  routine startup. Keep bootstrap credentials out of images and source control.

Implementation record (2026-10-23):

- Added a shared database-provider schema accepting `neon` and `postgres`,
  defaulting to `neon` when absent and rejecting unsupported or blank values.
  Runtime uses `DATABASE_URL`; seed modes use `DIRECT_URL`. Both use the same
  adapter factory and never switch providers after an error.
- Installed the user-approved direct dependency `@prisma/adapter-pg@7.9.1`,
  matching the installed Prisma version. Its dependencies provide `pg` and
  `@types/pg`; no separate direct driver/types dependencies were added. The local
  PostgreSQL adapter uses a five-second connection-acquisition timeout. Adapter
  selection needs no database schema migration.
- Inspected initialization: bootstrap skips an existing superadmin rather than
  replacing credentials; foundation preserves existing settings and additional
  grants. Existing focused tests verify these behaviors with mocked persistence.
- Existing migrations require `btree_gist`. Database image compatibility,
  migration application, and repeat initialization passed against local
  PostgreSQL. Database concurrency remains unverified in the offline
  installation.
- Existing reset and synthetic concurrency scripts remain Neon-only. Normal API
  startup does not run migrations, seeds, resets, or demo account creation.
- Focused provider/configuration/bootstrap/seed tests: 6 suites, 68 tests passed.
  Full unit suite: 79 suites, 809 tests passed. Lint, build, and `git diff --check`
  passed. Focused deep review found no material issues; adapter pool disposal was
  checked.
- Checks ran on host Node 26.8.1, outside the supported Node 22–24 range; supported
  runtime, Docker, Windows/macOS, database, and disconnected acceptance evidence
  remain outstanding. A complete offline installation is not yet available.

#### 2. Persistent local media

- Implement the existing media-provider interface for local uploads and deletes.
- Inspect media ownership, metadata fields, DTOs, and URL validation across
  catalog images and payment evidence. Make only necessary compatible changes;
  add a migration only if the inspected storage model requires one.
- Serve public images locally. Keep private proofs outside public static paths
  and preserve the existing authorization and expiring-access guarantees.
- Prevent path traversal and arbitrary file access; retain file validation,
  ownership checks, safe naming, and cleanup behavior on failed writes.
- Persist files in a dedicated Docker volume. Do not depend on Cloudinary or
  remote URLs for newly created local records.
- This milestone does not import online records or download existing cloud media.

Implementation record (2026-10-23):

- Added local JPEG/PNG/WebP uploads with validated dimensions and standard
  metadata removal, generated UUID filenames, atomic publication without
  overwrite, and failed-upload cleanup. Existing metadata fields are compatible;
  no additional dependency was required; the gallery URL compatibility migration
  is recorded below.
- Local startup creates and probes app-managed public/private directories.
  Unavailable directories fail startup; unavailable storage during operations
  fails without pretending files were deleted. New files and directories use
  restrictive permissions. Symlink directories/assets and arbitrary paths are
  rejected.
- Public image delivery and signed private proof delivery are implemented under
  `/media/local`. Existing evidence routes retain authentication and permissions
  before issuing five-minute HMAC capabilities. The URL cannot change its file,
  format, or expiry without invalidating the signature. Cloudinary remains the
  absent-setting default; no provider fallback or cloud import was added.
- Image responses use validated MIME types, `nosniff`, `no-store`, and a resource
  policy supporting the local frontend ports. Private URLs/referrers are redacted
  from API request logs, including mixed-case route variants.
- Added the [local media guide](../guides/local-media.md), linked it from the
  canonical frontend guide and docs index, and documented provider settings in
  `.env.example`. Developer `.local-media/` uploads are ignored by Git. Keep the
  media directory outside the application image and do not expose it via another
  static server; persistent Docker volume wiring is covered by milestone 4.
- Focused media/configuration checks passed (98 tests before the final Adobe
  color-marker regression was added). Final full unit suite passed: 82 suites,
  853 tests. Final lint, build, and diff checks passed. Full HTTP E2E suite passed:
  36 suites, 285 tests, including four real-filesystem local media route tests and
  authorization through the existing refund evidence endpoint. HTTP tests needed
  an authorized sandbox escape to bind temporary local ports; no live database
  reads or writes were performed.
- Focused deep review found and verified fixes for mixed-case signed-URL logging
  and missing-directory deletion behavior. No unresolved material source finding
  remains. Unit tests cover reopening retained files, expiry/tampering, namespace
  separation, traversal/symlinks, atomic collision cleanup, metadata, and storage
  failures.
- Checks used host Node 26.8.1. Node 22–24, Docker/Windows/macOS volume persistence,
  browser rendering (including EXIF orientation, CMYK, and animation), backup
  restoration, and disconnected workflow acceptance remain unverified. Local
  preparation does not perform EXIF autorotation; standard JPEG color-transform
  markers are retained, while color profiles and metadata are removed.
- Added a compatibility migration for the three catalog image tables. They now
  accept HTTPS provider URLs and the validated loopback HTTP URLs emitted by the
  local provider, covering package, accommodation, and equipment galleries.
  Payment-account QR uploads already use the local provider without an
  HTTPS-only database constraint, and private payment-evidence storage is
  unchanged.

#### 3. Disabled email workflows

- Suppress provider calls when email is disabled and document affected routes.
- Disable email-dependent password recovery and booking-management code flows
  with clear API responses and frontend messaging. Do not introduce a weaker
  verification bypass or disclose sensitive records.
- Keep ordinary staff login and authorized staff account-management workflows.
- Prevent futile notification retries or growing undeliverable queues in the
  disabled configuration; define whether each notification type is retained
  locally or skipped using current module behavior.
- Retain the online email behavior when its provider/features are enabled.

Implementation record (2026-10-23):

- Added `EMAIL_PROVIDER=resend|disabled`, defaulting to `resend` to preserve
  existing online behavior. Disabled mode rejects password recovery,
  booking-management OTPs, notification email, and the notification worker at
  environment validation time.
- Added runtime fail-closed checks before account or booking reads and before
  any Resend request. In-app staff notifications remain local; guest/reviewer
  email deliveries are not queued, and the worker does not inspect its email
  outbox while disabled.
- Kept authenticated staff booking amendments, cancellations, review decisions,
  holds, and revision history behind their existing permission checks. Only the
  public customer OTP and management-token paths require email verification.
- Updated the authentication and booking-management API descriptions plus the
  [local email guide](../guides/local-email.md) with the resulting `503`
  behavior and local staff workflow. Online Resend behavior remains selected by
  omission or `EMAIL_PROVIDER=resend`.
- Targeted email/configuration tests passed: 151 tests. Final full unit suite
  passed: 83 suites, 870 tests. Final lint and build passed, and the full HTTP
  E2E suite passed: 36 suites, 285 tests. These checks used host Node 26.8.1;
  live Resend behavior and disconnected browser operation remain unverified.
- Focused deep auth/security review caught and the final source fixed the shared
  booking gate scope and conditional Resend requirements. Staff booking changes
  remain available offline; public email-OTP paths fail closed.

#### 4. Docker deployment and both frontends

- Add a separate local Compose configuration with PostgreSQL, API, customer
  frontend, and staff frontend, plus persistent database/media volumes.
- Inspect both frontend repositories before deciding build contexts, Dockerfiles,
  ports, and runtime versus build-time API settings. Confirm repository locations
  and preserve unrelated changes before editing them.
- Distinguish container-internal service addresses from browser-accessible local
  URLs. Configure CORS and refresh cookies for the selected local origins.
- Prefer loopback-only published ports for this single-device scope. Choose and
  document local HTTP/HTTPS and cookie settings without weakening online security.
- Remove or locally bundle runtime dependencies on external fonts, scripts,
  images, CDNs, analytics, or other services in the required frontend workflows.
- Add readiness checks and safe initialization ordering. Provide developer
  start/stop/update commands; routine stop must retain volumes.
- Support Windows Docker Desktop and macOS Docker Desktop. Verify compatibility
  for AMD64 and ARM64 images; report any platform not actually tested.

Implementation record (2026-10-23):

- Confirmed the frontend repositories at `../munimuni_resort_booking` (Vite
  customer SPA, browser API base URL) and `../munimuni-resort-admin` (Next.js
  staff dashboard, server-only backend proxy). Both repositories were clean
  before the offline packaging changes.
- Added `docker-compose.local.yaml` with PostgreSQL 17, an idempotent migration/
  bootstrap initializer, the API, customer frontend, and staff frontend. The
  API and both browser services bind to loopback ports 3001, 5173, and 3000;
  PostgreSQL is internal-only. Named volumes retain database and local media
  files across stop, rebuild, and device restart.
- Added a Node 22 API image and inline Dockerfiles for the existing Vite and
  Next.js repositories. The customer build embeds the browser-visible API URL;
  the staff runtime proxy uses the internal `api` service address. Compose
  readiness checks order PostgreSQL, initialization, API, and frontends.
- Made frontend assets remote-first with local/system fallbacks: both frontends
  request Google Fonts when online, the customer requests the Google Maps embed,
  and staff login backgrounds request the remote image before the bundled
  placeholder. Offline map rendering falls back to the local location card
  after an offline event, load error, or timeout. User-clicked social/maps links
  remain outbound actions and are not required for local workflows.
- Added the [local Docker deployment guide](../guides/local-deployment.md), a
  sanitized `docker/local.env.example`, and explicit volume-preserving startup,
  update, backup, restore, and troubleshooting commands.
- `docker compose config` and all four image builds passed with the sanitized
  template. The local Docker engine is arm64. First-run migration/bootstrap,
  repeat initialization, named-volume startup, API readiness, staff login and
  refresh, public packages, and both frontend HTTP loads passed. The stack also
  started with `--pull never`; this proves the prepared images are sufficient
  for a no-pull restart, not a physically disconnected network run.
- A full `down` without `--volumes` followed by `up --pull never` recreated all
  containers and the seeded administrator still authenticated with HTTP 200.
- After moving both frontend repositories to `/school` siblings, Compose resolved
  the new build contexts, all four images rebuilt, and `up -d --pull never`
  recreated the stack while retaining its database/media volumes. The API
  readiness and public packages routes, customer home, staff login page, and
  staff login/refresh smoke checks returned HTTP 200. A routine stop/start also
  retained service health and route availability.
- A browser automation surface was unavailable in this environment, so visual
  browser rendering, form workflows, Windows/macOS Docker Desktop, and AMD64
  coverage remain open. The host-side checks used Node 26.8.1 outside the
  supported Node 22–24 range.

#### 5. Backup, recovery, documentation, and acceptance

- Provide explicit backup and restore commands for PostgreSQL and local media,
  using a coordinated maintenance/backup procedure so records and files agree.
- Restore only into an explicitly approved disposable target during verification.
- Document first setup, bootstrap, startup, shutdown, update, disk/storage errors,
  backup, restore, and the destructive nature of volume deletion.
- Update the relevant `docs/frontend-integrations/*.md` guide for completed API/workflow changes
  and `docs/README.md` with the local deployment guide.
- Keep this plan current with completed milestones, verification, and blockers.
  Archive it with the implementation record only after acceptance is established.

Implementation record (2026-10-23):

- The local deployment guide now provides coordinated database/media backup
  streams and a separate Compose-project restore procedure. The restore example
  requires an explicitly named disposable project and never uses the active
  installation's volumes.
- Backup commands use `pg_dump` from the PostgreSQL service and `tar` from the
  API image, avoiding hard-coded volume names and working with the configured
  Compose project name. A live smoke check produced a 254 KB SQL dump and a
  valid media tar archive containing the public/private directories; the active
  services were restarted afterward.
- The first smoke-test SQL and media artifacts were restored into a separate
  `munimuni-restore-test` project after waiting for PostgreSQL readiness. The
  restored API reported database readiness and the seeded administrator logged
  in with HTTP 200; that disposable project and its volumes were then removed.
- Updated the documented `pg_dump` command with `--no-owner --no-privileges` so
  a backup can restore into an independent local role. A fresh backup from the
  active installation (259 KB SQL and 982 KB media archive) restored into a new
  `munimuni-restore-proof` project without pulls. The imported database had no
  pending migrations, repeat-safe seed completed, and the API readiness route
  returned HTTP 200.
- The recovery archive contained one public catalog image and one private proof.
  The restored public image returned HTTP 200. A disposable superadmin used the
  restored booking-payment review route to receive a five-minute local private
  proof URL; redemption returned HTTP 200 and a tampered signature returned
  HTTP 403. Disposable demo credentials and volumes were removed afterward.

### Verification and acceptance criteria

Run relevant lint, unit tests, build, and route/contract E2E checks. Use only an
explicitly approved local/disposable database for database and concurrency tests.
Critical authentication, private-media, and financial-impacting changes require
a focused deep review under the repository's routing rules.

Prove the following with internet disconnected after images and dependencies
have been prepared:

- Cold startup of all services and fresh loads of both frontends succeed.
- First-run initialization works; repeat initialization/startup preserves existing
  credentials, records, and files.
- Staff login, refresh, logout, permissions, and authorized account management work.
- Required catalog operations, public quotes/availability, customer booking proof
  submission, staff review, and walk-in booking work using local media and data.
- Reservation payment recording, check-in/out, rentals, returns, and settlement
  retain existing validation, idempotency, and concurrency protections.
- Other required operational modules, including HRIS and housekeeping, work
  against the same local database.
- Public images render and private proofs remain accessible only through the
  intended authorized/expiring flow. Cross-owner and traversal attempts fail.
- Disabled email workflows give clear outcomes and make no external delivery calls.
- Container recreation and device restart preserve database records and files.
- A coordinated database/media backup restores successfully into a disposable
  installation, including private-proof access and representative workflows.
- Missing database, unavailable media storage, and invalid configuration fail
  clearly without silently resetting or switching to online services.

Record source checks, automated tests, actual disconnected browser evidence,
restore evidence, and platform coverage separately. Builds or mocked tests alone
do not establish offline readiness. Physical banking/payment transfers remain
external; the local system records staff-verified payments and proofs.

### Remaining implementation decisions

- Frontend paths are confirmed as `../munimuni_resort_booking` and
  `../munimuni-resort-admin` relative to the backend repository. The local
  ports/origins are API `3001`, staff `3000`, and customer `5173`; PostgreSQL is
  internal-only and uses PostgreSQL 17 Alpine.
- Future dependency additions still require notification before installation.
- The secure first-administrator setup is documented through the local
  environment template and bootstrap flow. Password recovery remains
  intentionally disabled in the offline installation.
- Determine which Windows/macOS and AMD64/ARM64 environments are available for
  actual verification; disclose remaining coverage gaps.

### Stop condition

Complete the independent single-device installation and the acceptance checks
above. Do not add synchronization, client-side offline mutation queues, a desktop
launcher, online data import, payment gateway automation, or unrelated features.
