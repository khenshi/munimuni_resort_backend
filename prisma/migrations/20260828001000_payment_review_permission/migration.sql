ALTER TABLE "payment_submissions" ALTER COLUMN "id" DROP DEFAULT;

INSERT INTO "permissions" ("id", "key", "description", "created_at")
VALUES (
  gen_random_uuid(),
  'payments:review',
  'Review private customer payment submissions',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT role."id", permission."id", CURRENT_TIMESTAMP
FROM "roles" AS role
CROSS JOIN "permissions" AS permission
WHERE role."key" IN ('SUPERADMIN', 'ADMIN', 'MANAGER')
AND permission."key" = 'payments:review'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
