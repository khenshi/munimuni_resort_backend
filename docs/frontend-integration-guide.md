# Frontend Integration Guide
# Frontend Integration Guide

This guide is the handoff contract for connecting a frontend application to the
current MuniMuni backend. It describes only features that already exist.

## Current backend scope

The backend currently provides:

- Health and database-readiness checks
- Staff authentication with access and rotating refresh tokens
- Staff account administration
- Initial roles and permissions
- Superadmin audit-log viewing
- Swagger/OpenAPI documentation

Customer booking, accommodations, pricing, availability, payments, and other
resort operations are not implemented yet. Do not build production frontend
flows that assume those endpoints already exist.

## Run and inspect the API

The backend owner must configure the private `.env` file and database. Frontend
developers should not commit or expose database URLs, JWT secrets, or bootstrap
credentials.

Start the API:

```bash
npm install
npm run prisma:generate
npm run start:dev
```

The default API prefix is `/api/v1`. If the backend runs on port `3001`, the
frontend base URL is:

```text
http://localhost:3001/api/v1
```

Useful checks:

```text
GET /api/v1/health/live
GET /api/v1/health/ready
GET /api/v1/docs
GET /api/v1/docs-json
```

Swagger is available only when `SWAGGER_ENABLED=true`. Treat Swagger as the
route and payload reference, while this document explains the client workflow.

## Local CORS configuration

The frontend origin must be listed in the backend's `CORS_ORIGINS`. An origin
includes the protocol and port. For example:

```dotenv
PORT=3001
CORS_ORIGINS=http://localhost:3000,http://localhost:5173
AUTH_COOKIE_SECURE=false
AUTH_COOKIE_SAME_SITE=lax
```

Restart the backend after changing environment variables. Use secure cookies
and HTTPS in production.

## Authentication model

The backend uses two tokens with different responsibilities:

| Token         | Delivery                         | Frontend storage       | Default lifetime |
| ------------- | -------------------------------- | ---------------------- | ---------------- |
| Access token  | Login/refresh JSON response       | Application memory only | 15 minutes       |
| Refresh token | `HttpOnly` cookie set by backend  | Browser-managed cookie | 7 days           |

Never put the access token in `localStorage`, `sessionStorage`, IndexedDB, a
normal JavaScript cookie, or a persisted state store. Keep it in memory, such as
React context or a non-persisted state store. The refresh cookie cannot and
should not be read by frontend JavaScript.

### Required login lifecycle

1. On application startup, call `POST /auth/refresh` with credentials included.
2. If refresh succeeds, keep the returned access token and user in memory.
3. If refresh returns `401`, show the login page. This is normal for a signed-out
   visitor.
4. Login through `POST /auth/login` with credentials included.
5. Send the access token as `Authorization: Bearer <token>` on protected calls.
6. If a protected request returns `401`, perform one refresh and retry the
   original request once.
7. If refresh fails, clear in-memory authentication and return to login.

Refresh tokens rotate. The frontend must allow only one refresh request at a
time. If several API calls receive `401` together, they should share one refresh
promise instead of each calling `/auth/refresh`. Concurrent refresh attempts
with the same old cookie can invalidate the session.

### Minimal API client example

```ts
const API_URL = 'http://localhost:3001/api/v1';

let accessToken: string | null = null;
let refreshInProgress: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  if (!refreshInProgress) {
    refreshInProgress = fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (response) => {
        if (!response.ok) return false;
        const body = (await response.json()) as AuthResponse;
        accessToken = body.accessToken;
        return true;
      })
      .finally(() => {
        refreshInProgress = null;
      });
  }

  return refreshInProgress;
}

export async function apiFetch(
  path: string,
  init: RequestInit = {},
  allowRetry = true,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);

  const response = await fetch(`${API_URL}${path}`, { ...init, headers });

  if (response.status === 401 && allowRetry && (await refreshAccessToken())) {
    return apiFetch(path, init, false);
  }

  return response;
}
```

For `login`, `refresh`, and `logout`, set `credentials: 'include'`. Do not add a
JSON `Content-Type` header when no JSON body is sent unless your client library
requires it.

## Authentication payloads

Login request:

```json
{
  "email": "admin@example.com",
  "password": "temporary-password"
}
```

Login and refresh response:

```ts
interface AuthResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: CurrentUser;
}

interface CurrentUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  permissions: string[];
  mustChangePassword: boolean;
}
```

The first bootstrap superadmin and every account created with a temporary
password have `mustChangePassword: true`. When this is true, route the user to a
change-password screen. Most protected business routes return `403` until the
password is changed.

```text
POST /api/v1/auth/change-password
```

```json
{
  "currentPassword": "temporary-password",
  "newPassword": "a-new-password-of-at-least-12-characters"
}
```

Changing the password revokes all refresh sessions. After success, clear the
access token and send the user back to login.

## Permissions and navigation

Use `user.permissions` to decide which menus and actions to show:

| Permission             | Frontend capability                  |
| ---------------------- | ------------------------------------ |
| `users:read`           | View staff accounts                  |
| `users:create`         | Create staff accounts                |
| `users:update`         | Edit staff identity or role          |
| `users:suspend`        | Suspend or reactivate staff          |
| `users:reset-password` | Assign a temporary password          |
| `roles:read`           | Load assignable roles                |
| `audit:read`           | View audit history                    |

Permission checks in the frontend improve navigation and user experience; they
are not security controls. The backend always makes the final authorization
decision.

Current management boundaries:

- `SUPERADMIN` can manage all initial roles and view audit logs.
- `ADMIN` can manage only `MANAGER` and `FRONT_DESK` accounts.
- Admin requests for privileged accounts may return `404` intentionally.
- Use `GET /roles` to populate role options instead of hardcoding assignable
  roles in a form.

## Available routes

### Public and session routes

| Method | Route                          | Notes                            |
| ------ | ------------------------------ | -------------------------------- |
| GET    | `/health/live`                 | API process status               |
| GET    | `/health/ready`                | Database connectivity            |
| POST   | `/auth/login`                  | Sets refresh cookie              |
| POST   | `/auth/refresh`                | Rotates refresh cookie           |
| POST   | `/auth/logout`                 | Clears current refresh session   |
| GET    | `/public/accommodation-types`  | Public accommodation catalog    |
| GET    | `/public/packages`             | List active packages            |
| GET    | `/public/packages/:slug`       | Active package details          |

### Protected staff routes

| Method | Route                              | Purpose                          |
| ------ | ---------------------------------- | -------------------------------- |
| GET    | `/auth/me`                         | Reload authenticated user        |
| PATCH  | `/auth/me`                         | Update own first or last name    |
| POST   | `/auth/logout-all`                 | Revoke every device session      |
| POST   | `/auth/change-password`            | Change current password          |
| POST   | `/users`                           | Create staff account             |
| GET    | `/users`                           | Search and paginate staff        |
| GET    | `/users/:id`                       | Staff account details            |
| PATCH  | `/users/:id`                       | Update identity or role          |
| PATCH  | `/users/:id/status`                | Suspend or reactivate            |
| POST   | `/users/:id/reset-password`        | Assign temporary password        |
| GET    | `/roles`                           | List roles and permissions       |
| GET    | `/permissions`                     | List permission catalog          |
| PUT    | `/roles/:key/permissions`          | Replace role permissions         |
| GET    | `/audit-logs`                      | Superadmin audit history         |
| POST   | `/amenities`                       | Create accommodation amenity    |
| GET    | `/amenities`                       | List accommodation amenities    |
| PATCH  | `/amenities/:id`                   | Update accommodation amenity    |
| POST   | `/accommodation-types`             | Create accommodation type       |
| GET    | `/accommodation-types`             | List accommodation types        |
| GET    | `/accommodation-types/:id`         | Accommodation type details      |
| PATCH  | `/accommodation-types/:id`         | Update type and amenities       |
| POST   | `/accommodation-units`             | Create physical unit            |
| GET    | `/accommodation-units`             | List physical units             |
| GET    | `/accommodation-units/:id`         | Physical unit details           |
| PATCH  | `/accommodation-units/:id`         | Update physical unit            |
| POST   | `/packages`                        | Create package                  |
| GET    | `/packages`                        | Search and filter packages      |
| GET    | `/packages/:id`                    | Staff package details           |
| PATCH  | `/packages/:id`                    | Update package and composition  |

All paths in these tables are relative to the `/api/v1` base URL.

Review Swagger for exact request schemas, response fields, filters, status codes,
and validation limits before building each screen.

## Error handling

The common documented error body is:

```ts
interface ApiError {
  statusCode: number;
  message: string | string[];
  error?: string;
  errors?: Array<{
    code: string;
    message: string;
    path: Array<string | number>;
  }>;
}
```

Handle status codes consistently:

| Status | Frontend behavior                                             |
| ------ | ------------------------------------------------------------- |
| `400`  | Show field validation or business-rule feedback               |
| `401`  | Refresh once; if refresh fails, return to login                |
| `403`  | Show access denied or redirect forced-password users           |
| `404`  | Show not found; do not assume the resource never exists        |
| `409`  | Show conflict, such as duplicate email or protected admin      |
| `429`  | Disable rapid retries and show a retry-later message            |
| `503`  | Show temporary backend/database unavailability                 |

For validation responses, map each `errors[].path` to the matching form field.
Do not display raw internal errors or retry mutations automatically.

## Recommended frontend implementation order

Keep the first frontend iteration small:

1. Create a base API client and environment-based API URL.
2. Add the startup refresh, login, logout, and in-memory auth state.
3. Add the forced-password-change screen.
4. Add a protected application shell and permission-aware navigation.
5. Add staff listing and account details.
6. Add create, edit, status, and password-reset actions one at a time.
7. Add the superadmin audit-log page.

At each step, confirm the request in Swagger, test `401`/`403` behavior, and
avoid starting screens for backend domains that have not reached a completed
milestone.

## Handoff checklist

- Agree on the backend URL for local development.
- Add the frontend origin to `CORS_ORIGINS`.
- Enable Swagger in the local backend environment.
- Share bootstrap login details through a private channel, never Git.
- Confirm the first login and forced-password-change flow.
- Confirm refresh still works after a browser reload.
- Confirm only one refresh request can run concurrently.
- Confirm menus use permissions and the backend still handles rejected actions.
- Keep generated or handwritten frontend API types aligned with Swagger.
- Report backend contract changes before working around them in frontend code.
