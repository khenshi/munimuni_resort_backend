# Milestone 3: Staff Authentication

## Goal

Authenticate authorized resort personnel securely while keeping normal protected
API requests stateless.

## Implemented scope

- Staff email and password login
- Argon2id password verification
- Short-lived access JWTs
- Rotating refresh JWTs backed by `AuthSession`
- Per-device session creation
- Current-session and all-device logout
- Password change with session revocation
- Forced-password-change enforcement
- Global JWT authentication guard
- Permission metadata and guard
- Public-route and current-user decorators
- Trusted-origin validation for cookie-authenticated operations
- Authentication-specific rate limits
- Zod request and response DTOs
- Swagger documentation

## Routes

| Method | Route                          | Purpose                             |
| ------ | ------------------------------ | ----------------------------------- |
| POST   | `/api/v1/auth/login`           | Authenticate and create a session   |
| POST   | `/api/v1/auth/refresh`         | Rotate the refresh token            |
| POST   | `/api/v1/auth/logout`          | Revoke the current session          |
| POST   | `/api/v1/auth/logout-all`      | Revoke all sessions for the user    |
| POST   | `/api/v1/auth/change-password` | Change password and revoke sessions |
| GET    | `/api/v1/auth/me`              | Return the current staff identity   |
| PATCH  | `/api/v1/auth/me`              | Update the current staff name       |

The self-service profile route accepts `firstName`, `lastName`, or both. It does
not allow staff to change their email, role, permissions, status, or password,
and each successful change is recorded in the audit log.

## Token strategy

### Access token

- Returned in the response body
- Stored only in frontend memory
- Sent as an `Authorization: Bearer` header
- Valid for 15 minutes by default
- Contains the user, session, role, permission, and forced-password claims
- Validated for signature, issuer, audience, type, and expiration

### Refresh token

- Stored in a credentialed `HttpOnly` cookie
- Valid for seven days by default
- Receives a unique token ID on every rotation
- Stored only as a SHA-256 hash in PostgreSQL
- Rotated with an atomic conditional database update
- Reuse of an older token revokes the affected session

## Security decisions

- Access and refresh JWT secrets must be different and at least 32 characters.
- Unknown emails still perform an Argon2 verification to reduce timing differences.
- Login and refresh return generic authentication failures.
- Cookie operations require an explicitly trusted `Origin`.
- `SameSite=None` is rejected unless secure cookies are enabled.
- Production deployments must use HTTPS and `AUTH_COOKIE_SECURE=true`.
- Authorization and cookie headers remain redacted from structured logs.
- Existing access tokens may remain valid for up to 15 minutes after session
  revocation; this preserves stateless normal requests.

## Frontend contract

- Send cookie requests with credentials enabled.
- Keep the access token in memory, not `localStorage`.
- On page reload, call the refresh endpoint to obtain a new access token.
- After password change, discard the access token and return to login.
- Do not weaken token expiry to support future offline workflows.

## Feature structure

```text
auth/
├── auth.controller.ts
├── auth.service.ts
├── auth.module.ts
├── decorators/
├── dto/
├── guards/
└── services/
```

Supporting files are grouped one level deep while the feature's primary entry
points remain visible at its root.

## Verification

- Strict TypeScript compilation
- Production build
- ESLint and Prettier
- Password hashing tests
- JWT signing and validation tests
- Login session tests
- Refresh-token reuse revocation test
- Trusted and untrusted origin tests
- Refresh-cookie security attribute tests
- Protected-route tests
- Existing health-route regression tests

## Deferred work

- Staff account creation and administration
- Administrative password resets
- Custom roles and permissions
- MFA and email recovery
- Customer authentication
- Offline synchronization
