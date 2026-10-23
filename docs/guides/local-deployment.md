# Local Docker deployment

This installation runs the backend, PostgreSQL, local media storage, customer
booking site, and staff dashboard on one Windows or macOS device. It has no
sync path to the online system. Initial image builds download the required base
images and npm packages; after those images are prepared, the application does
not need internet access to start.

## Repository layout

Run the Compose commands from the backend repository. The default sibling paths
are:

```text
code/school/
├── munimuni_resort_booking/
├── munimuni-resort-admin/
└── munimuni_resort_backend/
```

Set `CUSTOMER_FRONTEND_DIR` and `ADMIN_FRONTEND_DIR` in `docker/local.env` when
the frontend repositories are elsewhere. Docker Desktop must be allowed to
share those folders.

## First setup

Use Docker Desktop with Compose v2.17 or newer. Copy the local template and
replace the sample secrets and administrator password before starting:

```bash
cp docker/local.env.example docker/local.env
docker compose --env-file docker/local.env -f docker-compose.local.yaml build
docker compose --env-file docker/local.env -f docker-compose.local.yaml up -d
docker compose --env-file docker/local.env -f docker-compose.local.yaml ps
```

The `api-init` service waits for PostgreSQL, applies committed migrations, and
runs the idempotent foundation/bootstrap seed. It creates required roles,
permissions, settings, and the configured first administrator. It never resets
the database or creates demo accounts. A later start skips an existing
administrator and keeps operational records and media files.

Open these loopback URLs:

| Service | URL | Use |
| --- | --- | --- |
| Customer booking | `http://localhost:5173` | Public catalogue and booking |
| Staff dashboard | `http://localhost:3000` | Staff login and operations |
| API | `http://localhost:3001/api/v1` | Health and API access |
| API readiness | `http://localhost:3001/api/v1/health/ready` | Database readiness |

The customer Vite build uses the browser-visible API URL. The staff dashboard
uses its same-origin `/api/backend` proxy and reaches the API at the internal
Compose address `http://api:3001/api/v1`. The API allows both local frontend
origins and uses non-secure `SameSite=Lax` refresh cookies for loopback HTTP.
Keep secure cookies enabled for any HTTPS or online deployment.

Email is explicitly disabled in the local template. Staff login, password
changes, in-app notifications, and authorized staff booking operations remain
available. Password recovery and customer email-OTP management return a clear
unavailable response. See the [local email guide](./local-email.md).

Both frontends request their Google Fonts when online, with the customer using
system fonts and the staff dashboard using its bundled Next font variables as
local fallbacks. The customer also requests the Google Maps embed; its bundled
location card appears after an offline event, load error, or five-second
timeout. Facebook and Instagram remain optional outbound actions. Staff login
backgrounds request the remote image first and use the bundled placeholder when
it cannot be loaded.

## Routine operations

```bash
docker compose --env-file docker/local.env -f docker-compose.local.yaml logs -f api
docker compose --env-file docker/local.env -f docker-compose.local.yaml restart
docker compose --env-file docker/local.env -f docker-compose.local.yaml down
docker compose --env-file docker/local.env -f docker-compose.local.yaml up -d --build
```

`down` preserves the named `postgres-data` and `media-data` volumes. Rebuilding
images or restarting the device does not remove them. Never add `--volumes` to
a routine stop or update command.

To run without a network after preparation, disconnect the device and start the
same Compose project. All four images must already exist locally; do not use
`--pull` while disconnected.

## Backups and destructive actions

Create a coordinated database/media backup while the services are stopped or
in a maintenance window:

```bash
mkdir -p backups
docker compose --env-file docker/local.env -f docker-compose.local.yaml stop api customer-frontend staff-frontend
docker compose --env-file docker/local.env -f docker-compose.local.yaml exec -T postgres sh -c 'pg_dump --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > backups/database.sql
docker compose --env-file docker/local.env -f docker-compose.local.yaml run --rm --no-deps -T api sh -c 'tar czf - -C /app/.local-media .' > backups/media.tar.gz
docker compose --env-file docker/local.env -f docker-compose.local.yaml start api customer-frontend staff-frontend
```

The dump omits source-role ownership and privilege statements so it can be
restored into a disposable project with a different local PostgreSQL role.

The backup streams are created by the PostgreSQL and API images, so the command
does not depend on a hard-coded Docker volume name. Restore only into a
disposable local installation first:

```bash
cp docker/local.env.example docker/restore.env
# Set COMPOSE_PROJECT_NAME=munimuni-restore in docker/restore.env.
docker compose --env-file docker/restore.env -f docker-compose.local.yaml up -d postgres
docker compose --env-file docker/restore.env -f docker-compose.local.yaml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backups/database.sql
docker compose --env-file docker/restore.env -f docker-compose.local.yaml run --rm --no-deps -T api sh -c 'rm -rf /app/.local-media/public/* /app/.local-media/private/* && tar xzf - -C /app/.local-media' < backups/media.tar.gz
docker compose --env-file docker/restore.env -f docker-compose.local.yaml up -d --pull never
```

The restore project must use empty volumes and a separate project name. Check
readiness, staff login, public images, and private proof access before treating
the restore as usable. Restoring the SQL dump and media archive together keeps
database references and files aligned. `docker compose down --volumes` is
destructive: it deletes local database records and media files.

## Troubleshooting

- `api-init` fails: inspect `docker compose ... logs api-init`; check the local
  database URL, bootstrap values, and that the PostgreSQL volume is writable.
- The API is unhealthy: inspect `docker compose ... logs api` and open the
  readiness URL. The API does not switch to Neon or Cloudinary after a local
  failure.
- A frontend build cannot read its context: correct the frontend directory in
  `docker/local.env` and grant Docker Desktop file-sharing access.
- A port is occupied: change `CUSTOMER_PORT`, `ADMIN_PORT`, or `API_PORT` and
  update `CORS_ORIGINS`, `LOCAL_MEDIA_PUBLIC_ORIGIN`, and
  `CUSTOMER_API_BASE_URL` to match before rebuilding.
