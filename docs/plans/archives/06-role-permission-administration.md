# Milestone 6: Role and Permission Administration

## Goal

Allow superadmins to customize which code-defined permissions are assigned to
supported staff roles without allowing arbitrary permission creation or risking
loss of superadmin access.

## Implemented scope

- Read-only permission catalog
- Complete permission-set replacement for supported roles
- Superadmin-only service authorization
- Permission-key validation against the database catalog
- Duplicate-key request validation
- Transactional permission replacement
- Refresh-session revocation for every user with the changed role
- Audit logging with before-and-after permission sets
- Zod request and response DTOs
- Swagger error and success documentation

## Routes

| Method | Route                            | Permission         | Purpose                         |
| ------ | -------------------------------- | ------------------ | ------------------------------- |
| GET    | `/api/v1/permissions`            | `permissions:read` | View the permission catalog     |
| PUT    | `/api/v1/roles/:key/permissions` | `roles:update`     | Replace a role's permission set |

The supported role keys are `ADMIN`, `MANAGER`, and `FRONT_DESK`.
`SUPERADMIN` is intentionally rejected by request validation.

## Why replacement is used

The update route receives the complete intended permission set:

```json
{
  "permissions": ["users:read", "roles:read"]
}
```

This is easier to reason about than separate add/remove operations. The database
transaction deletes the previous assignments, creates the requested set,
revokes affected refresh sessions, and records the audit event as one atomic
operation.

Sending the existing set is an idempotent no-op and does not revoke sessions or
create a redundant audit event.

## Security decisions

- Permission keys remain defined by application code and seeded into the
  database. The API does not create, rename, or delete permission definitions.
- Only a user whose current token role is `SUPERADMIN` can view the full catalog
  or update assignments, even if another role accidentally receives the route
  permission.
- The `SUPERADMIN` role cannot be customized. It always receives every
  code-defined permission through the seed.
- Unknown and duplicate permission keys are rejected before existing
  assignments are changed.
- Users with the changed role have active refresh sessions revoked. Existing
  access tokens may remain valid for their normal short lifetime of up to 15
  minutes.
- Every actual change records `ROLE_PERMISSIONS_UPDATED` with safe before and
  after arrays and the number of sessions revoked.

## Seed behavior

The seed now distinguishes system recovery from resort customization:

- `SUPERADMIN` receives newly introduced code-defined permissions whenever the
  idempotent seed runs.
- Newly created initial roles receive their default permission assignments.
- Existing `ADMIN`, `MANAGER`, and `FRONT_DESK` permission assignments are not
  overwritten by later seed executions.

This prevents deployments from silently undoing superadmin customization.

## Database impact

No schema migration was required. The milestone uses the existing `Permission`,
`Role`, `RolePermission`, `AuthSession`, and `AuditLog` models.

The seed adds:

- `permissions:read`
- `roles:update`

Both are assigned by default only to `SUPERADMIN`.

## Verification

- Strict TypeScript compilation and production build
- ESLint and Prettier
- Unit tests for superadmin boundaries, catalog ordering, unknown keys,
  transactional replacement, session revocation, and audit recording
- End-to-end tests for JWT authentication, permission enforcement, protected
  superadmin role, duplicate keys, catalog responses, and replacement responses
- Existing authentication, user, audit, and health regression tests

## Deferred work

- Custom role creation
- Permission definition creation or deletion
- Custom names and descriptions for system roles
- Immediate access-token denylisting
