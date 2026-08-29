INSERT INTO "permissions" ("id", "key", "description", "created_at")
VALUES (
  gen_random_uuid(),
  'reservations:create',
  'Create customer reservations on behalf of guests',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT role."id", permission."id", CURRENT_TIMESTAMP
FROM "roles" AS role
CROSS JOIN "permissions" AS permission
WHERE role."key" IN ('SUPERADMIN', 'ADMIN', 'MANAGER', 'FRONT_DESK')
AND permission."key" = 'reservations:create'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
