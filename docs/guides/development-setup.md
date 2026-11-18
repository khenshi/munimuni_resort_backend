# Development setup

This guide starts from a clean clone and covers both supported development
profiles:

- **Online development:** the API uses Neon PostgreSQL, Cloudinary, and
  optionally Resend. The two frontends run with their normal Node development
  servers.
- **Offline development:** Docker runs PostgreSQL, the API, the customer
  frontend, the staff frontend, and local media on one device. Email-dependent
  workflows are disabled by default, but the local stack can use Resend when
  its email settings are added to the ignored `docker/local.env`.

The profiles are independent. Do not point the offline Compose installation at
the online database or reuse its named volumes for another profile.

The repositories pin npm 10.9.2 through `packageManager`. Keep that version when
running dependency commands locally; the Dockerfiles install the same npm
version before `npm ci` so optional platform dependencies resolve consistently
across fresh clones and host operating systems.

## 1. Clone the repositories

The three repositories should be siblings because the offline Compose file uses
the frontend directories as build contexts.

### macOS, Linux, or Git Bash

```bash
mkdir -p ~/Documents/code/school
cd ~/Documents/code/school

git clone https://github.com/khenshi/munimuni_resort_backend.git
git clone https://github.com/khenshi/munimuni_resort_booking.git
git clone https://github.com/khenshi/munimuni-resort-admin.git
```

### Windows PowerShell

```powershell
New-Item -ItemType Directory -Force "$HOME\Documents\code\school" | Out-Null
Set-Location "$HOME\Documents\code\school"

git clone https://github.com/khenshi/munimuni_resort_backend.git
git clone https://github.com/khenshi/munimuni_resort_booking.git
git clone https://github.com/khenshi/munimuni-resort-admin.git
```

The expected layout is:

```text
school/
├── munimuni_resort_backend/
├── munimuni_resort_booking/
└── munimuni-resort-admin/
```

Use the branch that contains the API and frontend changes you intend to run.
The current integration workspace uses `main` for the backend, `Polish` for the
customer frontend, and `main` for the staff frontend:

```bash
git -C munimuni_resort_backend checkout main
git -C munimuni_resort_booking checkout Polish
git -C munimuni-resort-admin checkout main
```

If those branches are not present in your clone, use the branch selected by
your team instead. Keep the three repositories on compatible integration
revisions.

## 2. Choose a development profile

`NODE_ENV` describes runtime posture; it does not switch online and offline
providers. Provider selection is explicit:

| Profile | `DATABASE_PROVIDER` | `MEDIA_PROVIDER` | `EMAIL_PROVIDER` |
| --- | --- | --- | --- |
| Online development | `neon` | `cloudinary` | `resend` or `disabled` |
| Offline development | `postgres` | `local` | `disabled` |

Keep all credentials in ignored `.env` files. Never commit API keys, database
URLs, signing keys, or administrator passwords.

## 3. Online development

Online development runs the backend and both frontends directly with Node.
The API requires a Neon pooled URL at runtime and a direct URL for migrations
and seed operations.

### Backend

Install the supported backend dependencies and create the environment file:

```bash
cd ~/Documents/code/school/munimuni_resort_backend
npm ci
cp .env.example .env
npm run prisma:generate
```

Edit `.env` with the online development values. The minimum provider settings
are:

```dotenv
NODE_ENV=development
DATABASE_PROVIDER=neon
DATABASE_URL=postgresql://...pooled-neon-url...
DIRECT_URL=postgresql://...direct-neon-url...
MEDIA_PROVIDER=cloudinary
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
EMAIL_PROVIDER=resend
RESEND_API_KEY=...
RESEND_FROM_EMAIL=verified-sender@example.com
```

Use separate random values of at least 32 characters for the JWT, booking
management, and recovery secrets. Set `CORS_ORIGINS` to the origins from which
the browser frontends will run. For an API served over local HTTP, use
`AUTH_COOKIE_SECURE=false`; for an HTTPS API, use `AUTH_COOKIE_SECURE=true`.

If email is not needed during online development, use the disabled profile
instead:

```dotenv
EMAIL_PROVIDER=disabled
PASSWORD_RECOVERY_ENABLED=false
NOTIFICATION_EMAIL_ENABLED=false
NOTIFICATION_WORKER_ENABLED=false
```

Apply migrations and run the repeat-safe foundation/bootstrap seed against an
explicitly approved development database:

```bash
npm run prisma:migrate:deploy
npm run prisma:seed
```

The bootstrap seed creates the configured first administrator only when no
superadmin exists. It does not reset operational records or create demo data.
Use the guarded testing reset and demo-account commands only with a dedicated
disposable development/test database.

Start the API:

```bash
npm run start:dev
```

The API is available at `http://localhost:3100/api/v1` when `PORT=3100`.

### Customer frontend

In a second terminal:

```bash
cd ~/Documents/code/school/munimuni_resort_booking
npm ci
cp .env.example .env
```

Set the browser-visible API URL in `.env`:

```dotenv
VITE_API_BASE_URL=http://localhost:3100/api/v1
```

For a hosted online API, replace it with that HTTPS API base URL. The value must
end in `/api/v1`. Start Vite:

```bash
npm run dev
```

Open `http://localhost:5173`.

### Staff frontend

In a third terminal:

```bash
cd ~/Documents/code/school/munimuni-resort-admin
npm ci
cp .env.example .env
```

Set the server-only backend proxy URL:

```dotenv
BACKEND_API_URL=http://localhost:3100/api/v1
```

For a hosted online API, use its HTTPS API base URL. Do not rename this to a
`NEXT_PUBLIC_` variable; the staff frontend keeps the upstream URL server-only.
Start Next.js:

```bash
npm run dev
```

Open `http://localhost:3200`. Browser requests use the same-origin
`/api/backend` proxy.

### Online checks

From the backend repository:

```bash
curl --fail http://localhost:3100/api/v1/health/ready
npm run lint
npm run build
npm test -- --runInBand
```

Frontend checks are:

```bash
# customer
npm run check

# staff
npm run format:check
npm run typecheck
npm run lint
npm test
npm run build
```

Run the frontend commands from their respective repositories. These checks do
not replace an authorized live-database or browser workflow check.

## 4. Offline development with Docker

The offline profile builds all four application images and stores PostgreSQL
and local media in named volumes. The first build downloads base images and
packages, so prepare it while internet access is available.

From the backend repository:

```bash
cd ~/Documents/code/school/munimuni_resort_backend
cp docker/local.env.example docker/local.env
```

Edit `docker/local.env` before the first start:

- Replace every sample secret with a distinct random value of at least 32
  characters.
- Replace `BOOTSTRAP_ADMIN_PASSWORD` with a unique local administrator
  password.
- Keep the sibling paths unless the repositories are elsewhere:
  `../munimuni_resort_booking` and `../munimuni-resort-admin`.
- Keep the default loopback ports unless they are already occupied.

Build and start the stack:

```bash
docker compose --env-file docker/local.env -f docker-compose.local.yaml build
docker compose --env-file docker/local.env -f docker-compose.local.yaml up -d
docker compose --env-file docker/local.env -f docker-compose.local.yaml ps
```

`api-init` waits for PostgreSQL, applies committed migrations, and runs the
repeat-safe foundation/bootstrap seed. It does not reset the database or media
volume.

Open:

| Service | URL |
| --- | --- |
| Customer frontend | `http://localhost:5173` |
| Staff frontend | `http://localhost:3200` |
| API | `http://localhost:3100/api/v1` |
| API readiness | `http://localhost:3100/api/v1/health/ready` |

The local profile uses local public images and signed private proof files. Email
recovery, customer email OTPs, and outbound email delivery are intentionally
disabled. Fonts and maps use remote-first loading with local/system fallbacks;
core local workflows do not require those external assets.

Verify the stack:

```bash
curl --fail http://localhost:3100/api/v1/health/ready
curl --fail http://localhost:3100/api/v1/public/packages
docker compose --env-file docker/local.env -f docker-compose.local.yaml logs --no-color api-init
```

After the images and dependencies are prepared, disconnect the device and use
the same project without pulling:

```bash
docker compose --env-file docker/local.env -f docker-compose.local.yaml down
docker compose --env-file docker/local.env -f docker-compose.local.yaml up -d --pull never
```

Routine `down` preserves `postgres-data` and `media-data`. Never add
`--volumes` to a routine stop or update; that deletes local records and media.
Use the [local Docker deployment guide](./local-deployment.md) for backup,
restore, and storage troubleshooting.

## 5. Switching profiles safely

Stop the running profile before starting the other one. Online host development
uses `.env` files in each repository; offline Docker uses `docker/local.env` and
its own named volumes.

Do not change only `NODE_ENV` and assume the providers changed. Confirm the
provider variables as a group, then restart or rebuild the selected profile:

```dotenv
# online development
DATABASE_PROVIDER=neon
MEDIA_PROVIDER=cloudinary
EMAIL_PROVIDER=resend

# offline development
DATABASE_PROVIDER=postgres
MEDIA_PROVIDER=local
EMAIL_PROVIDER=disabled
```

The online and offline databases are independent systems. Records, uploaded
files, sessions, and administrator passwords do not synchronize between them.

## 6. Common problems

- **`api-init` fails:** inspect `docker compose ... logs api-init`; check the
  PostgreSQL URL, bootstrap values, and secret lengths.
- **Staff opens at `/` with a redirect:** open `/login`; the dashboard protects
  the root route.
- **Customer cannot reach the API:** check `VITE_API_BASE_URL`, rebuild the
  customer bundle if it changed, and confirm backend `CORS_ORIGINS`.
- **Staff cannot reach the API:** check server-only `BACKEND_API_URL` and restart
  Next.js after changing `.env`.
- **Images fail offline:** confirm `MEDIA_PROVIDER=local`, the media volume is
  mounted, and the API is using the local Compose profile.
- **Email routes return `503`:** this is expected when
  `EMAIL_PROVIDER=disabled`; ordinary staff login remains available.
- **Docker cannot read sibling repositories on Windows:** allow the parent
  `school` directory in Docker Desktop file sharing and verify both paths in
  `docker/local.env`.
- **A port is occupied:** change `CUSTOMER_PORT`, `ADMIN_PORT`, or `API_PORT`
  together with the matching origins and frontend API URLs.

## 7. Keep credentials and data safe

Never commit `.env`, `docker/local.env`, backup archives, database exports,
media files, provider secrets, or access tokens. Do not run testing reset/demo
seed commands against a retained installation or any production database.
Create coordinated PostgreSQL/media backups before device migration or storage
maintenance, and restore into a separate disposable project before restoring an
active installation.
