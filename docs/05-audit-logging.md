# Milestone 5: Audit Logging

## Goal

Create an append-only security and administrative history that shows who
performed sensitive actions, what resource was affected, and when it happened.

## Implemented scope

- Immutable `AuditLog` persistence
- Transactional audit writes for successful state changes
- Best-effort recording of rejected login attempts
- Safe before-and-after account snapshots
- Request IP address and user-agent capture
- Paginated, filterable audit-log listing
- Superadmin-only access enforced by permission and role
- Zod request and response DTOs
- Swagger documentation

## Route

| Method | Route                | Permission   | Purpose                   |
| ------ | -------------------- | ------------ | ------------------------- |
| GET    | `/api/v1/audit-logs` | `audit:read` | List immutable audit logs |

The route accepts `page`, `limit`, `actorId`, `action`, `targetType`,
`targetId`, `from`, and `to`. Results are ordered newest first. Date filters
must be ISO 8601 timestamps with an offset, and `from` cannot be after `to`.

Only a `SUPERADMIN` with `audit:read` can use the route. The explicit role check
ensures that accidentally assigning the permission to another initial role does
not expose security history.

## Recorded events

- `AUTH_LOGIN_SUCCEEDED`
- `AUTH_LOGIN_FAILED`
- `AUTH_LOGOUT`
- `AUTH_LOGOUT_ALL`
- `AUTH_PASSWORD_CHANGED`
- `USER_CREATED`
- `USER_UPDATED`
- `USER_STATUS_CHANGED`
- `USER_PASSWORD_RESET`
- `ROLE_PERMISSIONS_UPDATED`

Successful state changes and their audit records use the same database
transaction. Neither is committed when the other fails. A rejected login has no
business transaction, so its audit write is best-effort and cannot replace the
generic authentication failure with an internal error.

## Stored information

- Authenticated actor, when one exists
- Action and target type
- Target UUID, when known
- Explicitly selected safe details
- Request IP address and user agent
- Server-generated creation timestamp

The actor relation uses `ON DELETE SET NULL`, preserving the event if account
deletion is introduced in a future milestone.

## Sensitive-data policy

Audit details are constructed explicitly rather than copying request bodies.
The implementation never records:

- Passwords or temporary passwords
- Password hashes
- Access or refresh tokens
- Cookies or authorization headers
- JWT secrets or other environment secrets

A failed login stores only the normalized attempted email and request metadata.
Account snapshots contain email, name, role, status, and forced-password state.

## Append-only behavior

There are no create, update, or delete audit-log API routes. Application code
creates audit rows only through `AuditService`. Database administrators still
retain infrastructure-level access, so database permissions and backups remain
part of the operational security model.

## Database impact

Migration `20260814010000_audit_logging` adds:

- The `audit_logs` table
- An optional actor foreign key to `users`
- Indexes for chronological, actor, action, and target queries
- The `audit:read` permission

The seed grants `audit:read` only to `SUPERADMIN`.

## Verification

- Strict TypeScript compilation and production build
- ESLint and Prettier
- Unit tests for superadmin access, pagination, event creation, final-superadmin
  safety, and authentication redaction
- End-to-end tests for JWT authentication, permission enforcement, query
  validation, and serialized responses
- Existing health, authentication, roles, and staff-administration regressions

## Deferred work

- Configurable retention and archival
- Audit export
- Login-risk detection and alerting
- Tamper-evident signing or external security-event storage
- Custom role and permission administration
