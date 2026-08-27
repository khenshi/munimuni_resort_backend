CREATE TABLE "guest_profiles" (
    "id" UUID NOT NULL,
    "first_name" VARCHAR(100) NOT NULL,
    "last_name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "address" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guest_profiles_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "reservations" ADD COLUMN "guest_profile_id" UUID;

WITH normalized_contacts AS (
    SELECT DISTINCT ON (
        lower(btrim("contact_email")),
        CASE
            WHEN left(btrim("contact_phone"), 1) = '+'
                THEN '+' || regexp_replace("contact_phone", '[^0-9]', '', 'g')
            ELSE regexp_replace("contact_phone", '[^0-9]', '', 'g')
        END
    )
        gen_random_uuid() AS "id",
        "contact_first_name" AS "first_name",
        "contact_last_name" AS "last_name",
        lower(btrim("contact_email")) AS "email",
        CASE
            WHEN left(btrim("contact_phone"), 1) = '+'
                THEN '+' || regexp_replace("contact_phone", '[^0-9]', '', 'g')
            ELSE regexp_replace("contact_phone", '[^0-9]', '', 'g')
        END AS "phone",
        "created_at"
    FROM "reservations"
    ORDER BY
        lower(btrim("contact_email")),
        CASE
            WHEN left(btrim("contact_phone"), 1) = '+'
                THEN '+' || regexp_replace("contact_phone", '[^0-9]', '', 'g')
            ELSE regexp_replace("contact_phone", '[^0-9]', '', 'g')
        END,
        "created_at",
        "id"
)
INSERT INTO "guest_profiles" (
    "id", "first_name", "last_name", "email", "phone", "created_at", "updated_at"
)
SELECT "id", "first_name", "last_name", "email", "phone", "created_at", CURRENT_TIMESTAMP
FROM normalized_contacts;

UPDATE "reservations" AS reservation
SET "guest_profile_id" = profile."id"
FROM "guest_profiles" AS profile
WHERE profile."email" = lower(btrim(reservation."contact_email"))
  AND profile."phone" = CASE
      WHEN left(btrim(reservation."contact_phone"), 1) = '+'
          THEN '+' || regexp_replace(reservation."contact_phone", '[^0-9]', '', 'g')
      ELSE regexp_replace(reservation."contact_phone", '[^0-9]', '', 'g')
  END;

ALTER TABLE "reservations" ALTER COLUMN "guest_profile_id" SET NOT NULL;

CREATE UNIQUE INDEX "guest_profiles_email_phone_key"
ON "guest_profiles"("email", "phone");
CREATE INDEX "guest_profiles_last_name_first_name_idx"
ON "guest_profiles"("last_name", "first_name");
CREATE INDEX "reservations_guest_profile_id_created_at_idx"
ON "reservations"("guest_profile_id", "created_at");

ALTER TABLE "reservations"
ADD CONSTRAINT "reservations_guest_profile_id_fkey"
FOREIGN KEY ("guest_profile_id") REFERENCES "guest_profiles"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "key", "description", "created_at")
VALUES
    (gen_random_uuid(), 'guests:read', 'View guest profiles, history, and occupant lists', CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'guests:update', 'Update guest profiles and reservation occupant lists', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT role."id", permission."id", CURRENT_TIMESTAMP
FROM "roles" AS role
CROSS JOIN "permissions" AS permission
WHERE role."key" IN ('SUPERADMIN', 'ADMIN', 'MANAGER', 'FRONT_DESK')
  AND permission."key" IN ('guests:read', 'guests:update')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
