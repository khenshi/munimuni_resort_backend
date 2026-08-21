# Deployment Debugging Retrospective

This document records the failures encountered during the first Render
deployment, how they were diagnosed, and what should be checked before a proper
production release.

## A useful debugging model

A Node backend deployment has three separate phases:

```text
Install dependencies → Compile application → Start compiled application
```

A failure in one phase should be fixed in that phase. Avoid changing database
code, application routes, or production secrets when the evidence points only
to dependency installation or compilation.

## Incident 1: `npm ci` rejected the lockfile

### Error

```text
npm ci can only install packages when package.json and package-lock.json
are in sync

Missing: @emnapi/core from lock file
Missing: @emnapi/runtime from lock file
```

### What it means

`npm ci` is intentionally strict. It installs the exact dependency tree in
`package-lock.json` and refuses to silently repair an incomplete lockfile.

This is desirable in deployment because the same commit should produce the same
dependency tree locally, in CI, and on Render.

### Cause

The lockfile did not completely describe npm's current transitive and optional
dependency tree. A normal local install can sometimes conceal this because
`node_modules` already contains packages from earlier installs.

### Fix

Regenerate the lockfile using the declared dependencies:

```bash
npm install --package-lock-only --ignore-scripts
```

Then test the deployment installation from scratch:

```bash
npm ci
```

The corrected lockfile must be committed.

### Lesson

Do not replace `npm ci` with `npm install` on Render merely to make the error go
away. That would allow deployment to modify dependency resolution implicitly
and make builds less reproducible.

## Incident 2: `nest: not found`

### Error

```text
sh: 1: nest: not found
```

### What it means

The `npm run build` script invokes the Nest CLI:

```json
"build": "prisma generate && nest build"
```

The shell could not find `node_modules/.bin/nest`, which means the Nest CLI was
not installed in the build environment.

### Cause

The Render environment uses `NODE_ENV=production`. npm may omit
`devDependencies` in production mode. The Nest CLI, TypeScript, test tools, and
other build tooling correctly live in `devDependencies`, but the compiler still
needs them during the build phase.

### Fix

Explicitly install development dependencies for the compilation phase:

```bash
npm ci --include=dev --production=false && npm run build
```

The running application still uses:

```bash
npm run start:prod
```

It does not invoke the Nest CLI at runtime.

### Render-specific lesson

Changing `render.yaml` does not prove an existing Render service is using the
new command. Always read the first build-log line:

```text
Running build command '...'
```

If it shows the old command, update or synchronize the Blueprint, check the
service's dashboard settings, deploy the latest commit, and clear the build
cache.

Also remove conflicting settings such as:

```text
NPM_CONFIG_PRODUCTION=true
NPM_CONFIG_OMIT=dev
```

### Lesson

Build dependencies are not the same as runtime dependencies. A production
build often needs development tools, even though the resulting server should
not use those tools while handling requests.

## Incident 3: `Cannot find module dist/main`

### Error

```text
Error: Cannot find module '/opt/render/project/src/dist/main'
```

### What it means

Dependency installation and compilation had succeeded, but the start command
pointed to a file that the compiler did not emit at that location.

The start command expected:

```text
dist/main.js
```

The original build produced:

```text
dist/src/main.js
```

### Cause

The TypeScript build included both application files under `src/` and
root-level Prisma configuration/seed files. TypeScript preserved their common
directory structure, placing application output below `dist/src/`.

### Fix

Scope `tsconfig.build.json` to production application source:

```json
{
  "compilerOptions": {
    "incremental": false,
    "rootDir": "./src"
  },
  "include": ["src/**/*.ts"]
}
```

The production build now emits the conventional entry point:

```text
dist/main.js
```

The existing production command remains valid:

```bash
node dist/main
```

### Why not just start `dist/src/main.js`?

Changing only the start path would make the deployment run, but it would retain
an unnecessarily broad runtime artifact containing compiled seed and Prisma
configuration files. Scoping the build produces a cleaner and more predictable
artifact.

### Incremental compilation issue

Nest clears `dist` before a build. TypeScript incremental metadata can conclude
that nothing changed and skip emitting files even after the output directory was
cleared. Production compilation now disables incremental mode so every release
emits a complete artifact.

## Security advisory seen during installation

npm reported three high-severity findings, but they describe one transitive
chain:

```text
prisma
└── @prisma/config
    └── deepmerge-ts
```

The current project does not pass HTTP request objects into this configuration
merge path. npm's proposed forced fix downgrades Prisma across a major version,
which could break the Prisma 7 configuration and Neon adapter.

Do not run:

```bash
npm audit fix --force
```

Track the advisory and upgrade Prisma when a compatible patched release is
available. Re-run the full build, migration, and test verification after that
upgrade.

## How to investigate the next failure

Use the last successful phase to narrow the search.

### Installation failed

Check:

- The exact build command shown in Render logs
- `package.json` and `package-lock.json` are committed and synchronized
- The Node/npm versions match `package.json#engines`
- Build-time development dependencies are included
- Registry/network errors are distinguished from dependency conflicts

Reproduce locally with:

```bash
npm ci --include=dev
```

### Compilation failed

Check the first TypeScript or Prisma error, not only the final exit code.

Reproduce with:

```bash
npm run build
```

Confirm the expected artifact:

```bash
test -f dist/main.js
```

### Process failed during startup

Check:

- The start command and compiled entry path
- Environment validation errors
- `DATABASE_URL` and required secrets
- Whether the server binds to `0.0.0.0` and Render's `PORT`
- The first stack trace before Render begins restart attempts

### Process started but health check failed

Compare:

```text
/api/v1/health/live
/api/v1/health/ready
```

- Liveness fails: the HTTP process cannot serve requests.
- Liveness succeeds but readiness fails: the API is running but Neon is not
  reachable or correctly configured.

### API works but browser login fails

Check:

- Exact frontend origins in `CORS_ORIGINS`
- HTTPS on frontend and backend
- `AUTH_COOKIE_SECURE=true`
- `AUTH_COOKIE_SAME_SITE=none` for different sites
- `credentials: 'include'` on login, refresh, and logout
- Browser network and cookie panels

## Proper-production checklist

The first successful Render deployment is a test deployment. Before treating it
as proper production, complete the following.

### Release integrity

- Deploy only a reviewed, tagged or recorded commit.
- Require unit tests, end-to-end tests, lint, formatting, and build checks.
- Confirm `npm ci --include=dev` works from a clean installation.
- Confirm `dist/main.js` exists after compilation.
- Keep `package-lock.json` committed.
- Enable automatic deployment only after manual deployment is stable.

### Environment and secrets

- Use unique production JWT secrets; never reuse local secrets.
- Use Neon pooled `DATABASE_URL` for runtime.
- Use Neon direct `DIRECT_URL` only for migration tooling.
- Configure exact customer and staff frontend origins.
- Remove temporary bootstrap credentials after seeding.
- Keep `.env` files and dashboard secrets out of Git and logs.
- Rotate any secret accidentally displayed or shared.

### Database releases

- Run `prisma migrate status` before release.
- Review migration SQL before applying it.
- Confirm Neon recovery/restore capability before destructive schema changes.
- Use `prisma migrate deploy`, never `migrate dev`, against production.
- Do not run seed or migrations inside every application startup.
- Prefer backward-compatible schema changes so application rollback remains
  possible.

### Runtime verification

- Configure `/api/v1/health/ready` as Render's health check.
- Run `npm run verify:deployment` after every release.
- Verify staff login, refresh, logout, and one permission-protected route.
- Verify public catalog routes without authentication.
- Check that authorization and cookie headers are redacted in logs.
- Monitor crashes, readiness failures, unusual `401`/`403` rates, and database
  connection errors.

### Public exposure

- Keep Helmet, rate limiting, and strict CORS enabled.
- Decide whether Swagger should remain public after frontend integration.
- Use a custom API domain when moving beyond the trial deployment.
- Verify cookies again after changing domains.
- Do not expose Prisma Studio, database URLs, seed commands, or administrative
  credentials.

### Rollback readiness

- Know the last healthy Render deployment and commit.
- Verify that the previous app version supports the current database schema.
- Document who can trigger application rollback and database recovery.
- Treat database restoration as a separate incident procedure, not an automatic
  consequence of application rollback.

## Final lesson

The three deployment failures were independent and sequential:

```text
Incomplete lockfile
  ↓ fixed installation
Missing build tooling
  ↓ fixed compilation
Incorrect output structure
  ↓ fixed startup
Healthy running service
```

Fixing the earliest failing phase and reproducing the platform command locally
keeps deployment debugging controlled, explainable, and low risk.
