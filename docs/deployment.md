# Deployment Guide

This guide deploys the NestJS API to Render while keeping Neon PostgreSQL as
the source of truth. The repository's `render.yaml` is the deployment contract.

For an explanation of the first deployment failures and their fixes, see the
[Deployment Debugging Retrospective](./deployment-debugging.md).

## Architecture

```text
Customer frontend ─┐
                   ├── HTTPS ── Render web service ── Neon pooled connection
Business frontend ─┘                         │
                                             ├── Neon direct connection
                                             │   (migrations only)
                                             └── Cloudinary CDN/media storage
```

The API filesystem is disposable. Image uploads pass through the API to
Cloudinary; image metadata is stored in PostgreSQL. Do not store uploads,
backups, or business data on the Render instance.

## Before the first deployment

1. Ensure all intended changes are committed and pushed to the deployment
   branch.
2. Run the local verification commands:

   ```bash
   npm ci --include=dev
   npm test -- --runInBand
   npm run test:e2e -- --runInBand
   npm run lint
   npm run format:check
   npm run build
   ```

3. Confirm the target database migration state:

   ```bash
   npx prisma migrate status
   ```

4. Review `git diff` for secrets. Never commit `.env` or copy connection URLs
   into documentation, issues, screenshots, or chat messages.

Production must report all seventeen committed repository migrations as applied,
including reservation deposits, private payment submissions, and the review
permission. Do not seed on every application startup or ordinary deployment.

## Create the Render service

1. Sign in to Render and connect the repository's Git provider.
2. Create a new Blueprint and select this repository.
3. Render reads `render.yaml` and proposes the `munimuni-backend` web service.
4. Keep automatic deployment disabled for the first rollout.
5. Supply every environment value marked `sync: false`.

The Blueprint configures:

| Setting      | Value                                   |
| ------------ | --------------------------------------- |
| Runtime      | Node                                    |
| Build        | `npm ci --include=dev && npm run build` |
| Start        | `npm run start:prod`                    |
| Health check | `/api/v1/health/ready`                  |

Render provides `PORT`. The API already listens on `0.0.0.0` and reads that
value at runtime.

## Production environment

Use `.env.production.example` as the checklist, not as a file to upload.

### Required secrets

- `DATABASE_URL`: Neon pooled connection URL used by the running API
- `DIRECT_URL`: Neon direct connection URL used by Prisma migration commands
- `JWT_ACCESS_SECRET`: unique random value of at least 32 characters
- `JWT_REFRESH_SECRET`: a different unique random value
- `CLOUDINARY_CLOUD_NAME`: production Cloudinary cloud name
- `CLOUDINARY_API_KEY`: production Cloudinary API key
- `CLOUDINARY_API_SECRET`: production Cloudinary API secret; server-only

Keep `RESERVATION_DEPOSIT_PERCENTAGE=50` and
`RESERVATION_PAYMENT_WINDOW_HOURS=24` unless the resort approves a policy
change. These values affect only newly created reservations because every
booking stores its own snapshot.

Render can generate the JWT secrets from the Blueprint. Do not replace both
with the same value. Configure all three Cloudinary values directly in Render
and never expose the API secret to either frontend. Development and production
use separate credentials and environment-prefixed folders so their assets
cannot overwrite one another.

### Cloudinary setup

Use production-specific Cloudinary credentials. The backend creates scoped
folders in this form:

```text
munimuni/production/<resource-type>/<resource-id>
```

Do not create matching folders in Render or expose any Cloudinary secret as a
frontend environment variable. Restrict dashboard access to authorized
operators, configure usage alerts or a monthly usage review, and confirm the
account can deliver automatic quality/format transformations used by the
frontends.

Cloudinary and PostgreSQL do not share a transaction. If a database write fails
after upload, the API attempts to delete the uploaded provider asset. If a
database write fails after provider deletion, structured logs identify the
inconsistent image record for manual repair. Monitor these cleanup and
inconsistency log events; do not retry by deleting database rows manually until
the provider and record state are confirmed.

### Frontend origin and refresh cookie

`CORS_ORIGINS` is a comma-separated allowlist with no wildcard:

```env
CORS_ORIGINS=https://customer.example.com,https://staff.example.com
```

Use the exact scheme and hostname of each frontend. Do not add a trailing path.
When the frontend and backend are hosted on different sites, use:

```env
AUTH_COOKIE_SECURE=true
AUTH_COOKIE_SAME_SITE=none
```

The frontend must send `credentials: 'include'` for login, refresh, and logout.
Access tokens remain in frontend memory and are sent through the `Authorization`
header.

### Swagger

Swagger may remain enabled during team integration with
`SWAGGER_ENABLED=true`. Its production URL is `/api/v1/docs`. Disable it later
if public API documentation is no longer required.

### Bootstrap variables

`BOOTSTRAP_ADMIN_*` values are only for an intentional first seed. They are not
needed for ordinary startup or deployment. Remove them from the service after
bootstrap if they were temporarily configured.

## Database migration policy

Never use `prisma migrate dev` against the deployed database. Production uses:

```bash
npm run prisma:migrate:deploy
```

For the Milestone 11 release, apply the three image migrations before deploying
the application version that reads the new relations:

```bash
npm run prisma:migrate:deploy
npx prisma migrate status
```

Run both commands with the production `DIRECT_URL`. `migrate status` must report
no pending migrations before application traffic reaches the new version.

For a future release containing a migration:

1. Review the generated SQL.
2. Create a Neon restore point or confirm the available recovery window.
3. Run the complete local test suite.
4. Apply `npm run prisma:migrate:deploy` using the production `DIRECT_URL`.
5. Deploy the application version that expects the new schema.
6. Run the health and feature smoke checks.

Do not add migrations or seeding to `start:prod`. Application instances may
restart independently, while schema changes must be an explicit release step.
A dedicated pre-deploy command or CI release job can automate migrations later.

Prefer backward-compatible schema changes: add structures first, deploy code
that supports them, backfill if needed, and tighten constraints later.

## First deployment

1. Confirm the environment values in Render.
2. Trigger a manual deploy of the committed deployment branch.
3. Watch the build logs for Prisma generation and Nest compilation.
4. Watch runtime logs for environment validation or database errors.
5. Wait until Render reports the readiness health check as healthy.

Expected public checks:

```text
GET /api/v1/health/live
GET /api/v1/health/ready
GET /api/v1/docs
```

The readiness response must report `checks.database` as `up`.

## Automated health verification

Run the repository smoke check against the Render URL:

```bash
DEPLOYMENT_URL=https://munimuni-backend.onrender.com \
  npm run verify:deployment
```

Alternatively, set `DEPLOYMENT_URL` in the local `.env` file and run:

```bash
npm run verify:deployment
```

The verifier loads `.env` automatically. A value supplied directly in the
terminal or CI environment takes precedence over the file.

For a non-default API prefix, also set `API_PREFIX`. The verifier allows a
bounded cold-start window of four 20-second attempts per health route. It still
fails if the process or database remains unavailable or a response is malformed.

## Manual smoke-test checklist

After automated health verification, test through Swagger or an API client:

- Staff login succeeds.
- The refresh response sets an `HttpOnly` and `Secure` cookie.
- Refresh and logout work with the trusted frontend origin.
- A missing access token returns `401` on staff routes.
- A user without the required permission receives `403`.
- Public accommodation and package routes work without authentication.
- Public reservation availability works without authentication.
- Reservation creation and lookup are present in Swagger, but do not create a
  production smoke-test booking unless cleanup is planned.
- A staff token with `reservations:read` can list reservations.
- Staff without `reservations:update` or `reservations:assign` receive `403` on
  the corresponding routes.
- Staff without `payments:review` receive `403` on payment-proof review routes.
- Staff accommodation, package, and equipment lists return expected responses.
- Staff can upload one small test image to a designated test resource, reorder
  it, update its alt text/cover state, and delete it again.
- Public package responses contain ordered package images and ordered
  accommodation-type images on requirements.
- Equipment assets return their equipment type's ordered images without
  provider IDs or internal folder names.
- Invalid or oversized image uploads return `400`; provider failures return a
  sanitized `502` without Cloudinary response details.
- On a designated test booking, proof access uses a short-lived signed URL and
  never exposes a permanent public Cloudinary URL. Clean up the test booking and
  authenticated Cloudinary asset afterward.
- Approving a test proof creates exactly one ledger payment. Do not repeat this
  mutation against a real production booking.
- Application logs redact authorization and cookie headers.

Do not perform create/update tests against production unless the test resource,
Cloudinary asset, and database cleanup procedure are intentional.

## Connect a frontend

Set the frontend API base URL to:

```env
VITE_API_BASE_URL=https://munimuni-backend.onrender.com/api/v1
```

Use the equivalent public variable for other frameworks. Ensure the frontend
URL is present in `CORS_ORIGINS` and redeploy the backend if it changed.

Browser verification should include login, refresh after a page reload, and
logout. Confirm the refresh cookie is stored for the API domain and cleared by
logout.

## Application rollback

If a deployment fails before becoming healthy, keep the last healthy deployment
running and inspect the failed logs.

If a newly active version is faulty:

1. Stop additional deploys.
2. Roll back to the last known-good commit or Render deployment.
3. Run `npm run verify:deployment` against the restored service.
4. Verify login and one read-only protected route.

An application rollback is safe only when the previous application supports the
current database schema.

## Database recovery

Prisma migrations do not provide automatic down migrations. Do not improvise a
reverse SQL migration during an incident.

For a harmful database change:

1. Stop writes if continuing would cause more damage.
2. Preserve logs and identify the migration and deployment involved.
3. Use a planned corrective migration when data is intact, or Neon recovery
   when restoration is required.
4. Point the API at the recovered database only after validating migrations.
5. Run readiness and targeted data checks before restoring frontend access.

## Common failures

### Build cannot read `DIRECT_URL`

Add the Neon direct URL to Render. Prisma loads its configuration during client
generation even though application traffic uses the pooled URL.

### Environment validation stops startup

Read the validation error in service logs and compare every value with
`.env.production.example`. Dashboard values for booleans and numbers are still
entered as text.

### Image upload returns `502`

Confirm all three Cloudinary values belong to the same production account and
that the account is available. Check structured server logs for the operation
and resource ID. Do not return or paste provider response bodies, API secrets,
or signed values into client errors, tickets, or chat.

### Readiness returns `503`

Check the Neon project state, `DATABASE_URL`, connection limits, and Render
outbound connectivity. Liveness may remain `200` while the database is down.

### Login works in an API client but not a browser

Check the exact origin in `CORS_ORIGINS`, HTTPS, `credentials: 'include'`,
`AUTH_COOKIE_SECURE=true`, and `AUTH_COOKIE_SAME_SITE=none`.

### Service starts locally but not on Render

Confirm the service uses `npm run start:prod`, the build produced `dist/main.js`,
and Render supplies `PORT`. Do not hardcode a production port.
