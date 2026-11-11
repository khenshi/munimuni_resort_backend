# Docker development quick guide

This uses a separate local PostgreSQL database. It does not copy or modify the
Neon database. On first start, Docker applies all committed migrations and runs
the same foundation/bootstrap seed as `npm run prisma:seed`.

The API and `docker:reset:testing` use the same Docker database:
`munimuni_local`. The separate `compose.test.yaml` database is only for
isolated E2E tests.

## First setup

From the backend repository:

```bash
cp docker/local.env.example docker/local.env
# Edit docker/local.env: set the local admin password and replace sample secrets.
npm run docker:up
npm run docker:status
```

Use `docker:up` after code or dependency changes. For a normal restart using
the existing images, use `npm run docker:start`.

## Live-reload development

Use the development Compose override when you want code changes to update
without rebuilding images:

```bash
npm run docker:dev:up       # first start or dependency changes
npm run docker:dev:start    # later starts, reuses the dev images
npm run docker:dev:restart  # quick restart of app containers
npm run docker:dev:status
npm run docker:dev:logs
npm run docker:dev:down
```

The API, customer frontend, and staff frontend source folders are mounted into
their containers and run in watch mode. The browser URLs stay the same.
The quick restart preserves PostgreSQL, media, and seeded data. Use `docker:dev:up`
after dependency or environment changes.

The default URLs are:

- API: `http://localhost:3100/api/v1`
- Customer frontend: `http://localhost:5173`
- Staff frontend: `http://localhost:3200`

## Seed or migrate again

```bash
npm run docker:migrate       # apply pending migrations
npm run docker:seed          # foundation + bootstrap account, repeat-safe
npm run docker:seed:demo    # optional demo staff accounts only
npm run docker:reset:testing # destructive full development fixture reset
```

The normal seed does not delete data. Demo accounts use the credentials in
the [test-account guide](../test-accounts.md) and are for development only.

`docker:reset:testing` replaces the Docker database contents with the complete
development/test fixture dataset from `prisma/reset-testing.ts`. Run it only
against this local Docker database. If you changed `POSTGRES_DB` or `DIRECT_URL`,
update `TEST_DATABASE_RESET_TARGET` in `docker/local.env` to
`postgres/<database-name>` first.

## Daily commands

```bash
npm run docker:logs
npm run docker:status
npm run docker:down
npm run docker:start
```

`docker:down` preserves the local database and media volumes. To intentionally
delete them and start completely fresh, run the Compose command below:

```bash
docker compose --env-file docker/local.env -f docker-compose.local.yaml down --volumes
```

This permanently deletes the Docker database and local media files.
