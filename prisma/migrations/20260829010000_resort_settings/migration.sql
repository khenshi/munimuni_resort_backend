CREATE TABLE "resort_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "day_tour_daily_capacity" INTEGER NOT NULL DEFAULT 100,
    "reservation_deposit_percentage" INTEGER NOT NULL DEFAULT 50,
    "reservation_payment_window_hours" INTEGER NOT NULL DEFAULT 24,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "resort_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "resort_settings_singleton" CHECK ("id" = 1),
    CONSTRAINT "resort_settings_day_tour_capacity" CHECK ("day_tour_daily_capacity" BETWEEN 1 AND 10000),
    CONSTRAINT "resort_settings_deposit_percentage" CHECK ("reservation_deposit_percentage" BETWEEN 1 AND 100),
    CONSTRAINT "resort_settings_payment_window" CHECK ("reservation_payment_window_hours" BETWEEN 1 AND 720)
);

INSERT INTO "resort_settings" (
  "id",
  "day_tour_daily_capacity",
  "reservation_deposit_percentage",
  "reservation_payment_window_hours",
  "updated_at"
) VALUES (1, 100, 50, 24, CURRENT_TIMESTAMP);

INSERT INTO "permissions" ("id", "key", "description", "created_at")
VALUES
  (gen_random_uuid(), 'settings:read', 'View resort operational settings', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'settings:update', 'Update resort operational settings', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT role."id", permission."id", CURRENT_TIMESTAMP
FROM "roles" AS role
CROSS JOIN "permissions" AS permission
WHERE role."key" IN ('SUPERADMIN', 'ADMIN')
AND permission."key" IN ('settings:read', 'settings:update')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
