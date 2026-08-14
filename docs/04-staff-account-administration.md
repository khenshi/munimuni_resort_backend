# Milestone 4: Staff Account Administration

## Goal

Allow authorized resort administrators to manage staff login accounts safely,
without introducing custom-role editing or broader HR functionality.

## Implemented scope

- Create staff accounts with temporary passwords
- Paginated staff listing with role, status, and text filters
- Staff account details
- Name, email, and role updates
- Account suspension and reactivation
- Administrative password reset
- Read-only role and permission discovery
- Zod request and response DTOs
- Swagger documentation

## Routes

| Method | Route                              | Permission             | Purpose                          |
| ------ | ---------------------------------- | ---------------------- | -------------------------------- |
| POST   | `/api/v1/users`                    | `users:create`         | Create a staff account           |
| GET    | `/api/v1/users`                    | `users:read`           | List visible staff accounts      |
| GET    | `/api/v1/users/:id`                | `users:read`           | Get a visible staff account      |
| PATCH  | `/api/v1/users/:id`                | `users:update`         | Update identity or role          |
| PATCH  | `/api/v1/users/:id/status`         | `users:suspend`        | Suspend or reactivate an account |
| POST   | `/api/v1/users/:id/reset-password` | `users:reset-password` | Assign a temporary password      |
| GET    | `/api/v1/roles`                    | `roles:read`           | List assignable roles            |

The list route accepts `page`, `limit`, `search`, `status`, and `role` query
parameters. Search is case-insensitive across email, first name, and last name.

## Role boundaries

- `SUPERADMIN` can view and manage every initial role.
- `ADMIN` can view, create, and manage only `MANAGER` and `FRONT_DESK` accounts.
- A privileged account outside an admin's boundary is returned as not found.
- Role options use the same boundary, preventing the frontend from presenting
  assignments that the current user cannot make.
- Permissions still protect individual routes; role boundaries are enforced in
  the service and database query as a second authorization layer.

## Security and lifecycle decisions

- Temporary passwords are hashed with the existing Argon2id password service
  and are never returned by the API.
- Newly created and administratively reset accounts must change their password
  on their next authenticated session.
- Role changes, suspension, and administrative password resets revoke all active
  refresh sessions for the target account.
- Administrators cannot change their own role or status through these routes and
  cannot administratively reset their own password.
- The final active superadmin cannot be demoted or suspended.
- A PostgreSQL transaction-scoped advisory lock serializes operations that could
  otherwise remove the final active superadmin concurrently.
- Accounts are suspended instead of deleted so identity and future audit history
  can remain referentially intact.

Access JWTs remain stateless and can live until their normal short expiration
after session revocation. The default maximum window is 15 minutes.

## Database impact

No schema change or new migration was required. This milestone uses the existing
`User`, `Role`, `Permission`, `RolePermission`, and `AuthSession` models and the
permissions seeded in Milestone 2.

## Verification

- Production compilation
- Strict TypeScript checking
- ESLint and Prettier
- Unit tests for role hierarchy, session revocation, and final-superadmin safety
- End-to-end tests for authentication, permission enforcement, validation,
  response redaction, user listing, and role discovery
- Existing authentication and health-route regression tests

## Deferred work

- Custom role and permission editing
- Audit-log persistence and viewing
- Staff HR profiles and job assignments
- MFA and email-based recovery
- Offline synchronization
