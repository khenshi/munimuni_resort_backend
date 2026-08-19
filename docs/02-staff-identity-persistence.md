# Milestone 2: Staff Identity Persistence and Bootstrap

## Goal

Establish the minimum database model required for authenticated resort personnel
without creating customer, staff HR, booking, or other business records.

## Implemented scope

- `User` model for staff login identities
- `Role` model with stable role keys
- `Permission` model with stable permission keys
- Explicit `RolePermission` relationship
- `AuthSession` model for per-device refresh sessions
- `ACTIVE` and `SUSPENDED` user statuses
- Initial PostgreSQL migration
- Idempotent Prisma seed command
- Argon2id hashing for the first superadmin password
- Separate Zod validation for bootstrap-only environment values

## Initial roles

- `SUPERADMIN`
- `ADMIN`
- `MANAGER`
- `FRONT_DESK`

## Initial permissions

- `users:read`
- `users:create`
- `users:update`
- `users:suspend`
- `users:reset-password`
- `roles:read`
- `roles:update`
- `permissions:read`

## Important decisions

- A user has exactly one role until a real requirement justifies multiple roles.
- Staff HR records and login accounts are separate concepts.
- Customers do not require user accounts to make future public bookings.
- Roles and permissions are database-backed to support future customization.
- A refresh session belongs to one user and represents one device login.
- Deleting a user cascades to their sessions.
- A role referenced by users cannot be deleted.
- Refresh-token hashes are unique and raw refresh tokens are never persisted.
- Running the seed again never overwrites an existing superadmin password.

## Bootstrap process

Configure the direct Neon connection and `BOOTSTRAP_ADMIN_*` values, then run:

```bash
npm run prisma:migrate:deploy
npm run prisma:seed
```

The initial superadmin starts with `mustChangePassword = true`.

## Verification

- Prisma schema validation
- Generated Prisma Client
- Reviewed migration SQL and database constraints
- Strict TypeScript compilation
- Bootstrap configuration tests
- Existing application regression tests

The migration and seed require a configured Neon database and are not applied by
repository-only tests.

## Deferred work

- Authentication endpoints
- Staff account administration
- Custom role management
- Customer identities
- Staff HR profiles
- Audit history
