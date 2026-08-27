CREATE TYPE "PaymentMethod" AS ENUM (
    'CASH',
    'BANK_TRANSFER',
    'E_WALLET',
    'CARD',
    'OTHER'
);

CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(32) NOT NULL,
    "reservation_id" UUID NOT NULL,
    "amount" DECIMAL(12, 2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "external_reference" VARCHAR(150),
    "note" VARCHAR(500),
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "recorded_by_user_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ(3),
    "voided_by_user_id" UUID,
    "void_reason" VARCHAR(500),
    "idempotency_key" UUID,
    "idempotency_fingerprint" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0),
    CONSTRAINT "payments_void_metadata_complete" CHECK (
        ("voided_at" IS NULL AND "voided_by_user_id" IS NULL AND "void_reason" IS NULL)
        OR
        ("voided_at" IS NOT NULL AND "voided_by_user_id" IS NOT NULL AND "void_reason" IS NOT NULL)
    ),
    CONSTRAINT "payments_idempotency_metadata_complete" CHECK (
        ("idempotency_key" IS NULL AND "idempotency_fingerprint" IS NULL)
        OR
        ("idempotency_key" IS NOT NULL AND "idempotency_fingerprint" IS NOT NULL)
    )
);

CREATE TABLE "payment_refunds" (
    "id" UUID NOT NULL,
    "reference" VARCHAR(32) NOT NULL,
    "payment_id" UUID NOT NULL,
    "amount" DECIMAL(12, 2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "external_reference" VARCHAR(150),
    "reason" VARCHAR(500) NOT NULL,
    "refunded_at" TIMESTAMPTZ(3) NOT NULL,
    "recorded_by_user_id" UUID NOT NULL,
    "voided_at" TIMESTAMPTZ(3),
    "voided_by_user_id" UUID,
    "void_reason" VARCHAR(500),
    "idempotency_key" UUID,
    "idempotency_fingerprint" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_refunds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_refunds_amount_positive" CHECK ("amount" > 0),
    CONSTRAINT "payment_refunds_void_metadata_complete" CHECK (
        ("voided_at" IS NULL AND "voided_by_user_id" IS NULL AND "void_reason" IS NULL)
        OR
        ("voided_at" IS NOT NULL AND "voided_by_user_id" IS NOT NULL AND "void_reason" IS NOT NULL)
    ),
    CONSTRAINT "payment_refunds_idempotency_metadata_complete" CHECK (
        ("idempotency_key" IS NULL AND "idempotency_fingerprint" IS NULL)
        OR
        ("idempotency_key" IS NOT NULL AND "idempotency_fingerprint" IS NOT NULL)
    )
);

CREATE UNIQUE INDEX "payments_reference_key" ON "payments"("reference");
CREATE UNIQUE INDEX "payments_idempotency_key_key" ON "payments"("idempotency_key");
CREATE INDEX "payments_reservation_id_received_at_idx" ON "payments"("reservation_id", "received_at");
CREATE INDEX "payments_recorded_by_user_id_created_at_idx" ON "payments"("recorded_by_user_id", "created_at");
CREATE INDEX "payments_voided_by_user_id_idx" ON "payments"("voided_by_user_id");

CREATE UNIQUE INDEX "payment_refunds_reference_key" ON "payment_refunds"("reference");
CREATE UNIQUE INDEX "payment_refunds_idempotency_key_key" ON "payment_refunds"("idempotency_key");
CREATE INDEX "payment_refunds_payment_id_refunded_at_idx" ON "payment_refunds"("payment_id", "refunded_at");
CREATE INDEX "payment_refunds_recorded_by_user_id_created_at_idx" ON "payment_refunds"("recorded_by_user_id", "created_at");
CREATE INDEX "payment_refunds_voided_by_user_id_idx" ON "payment_refunds"("voided_by_user_id");

ALTER TABLE "payments"
ADD CONSTRAINT "payments_reservation_id_fkey"
FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payments"
ADD CONSTRAINT "payments_recorded_by_user_id_fkey"
FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payments"
ADD CONSTRAINT "payments_voided_by_user_id_fkey"
FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_refunds"
ADD CONSTRAINT "payment_refunds_payment_id_fkey"
FOREIGN KEY ("payment_id") REFERENCES "payments"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_refunds"
ADD CONSTRAINT "payment_refunds_recorded_by_user_id_fkey"
FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_refunds"
ADD CONSTRAINT "payment_refunds_voided_by_user_id_fkey"
FOREIGN KEY ("voided_by_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "key", "description", "created_at")
VALUES
    (gen_random_uuid(), 'payments:read', 'View reservation balances and payment history', CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'payments:create', 'Record reservation payments', CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'payments:void', 'Void incorrect payment and refund records', CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'payments:refund', 'Record reservation payment refunds', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT role."id", permission."id", CURRENT_TIMESTAMP
FROM "roles" AS role
CROSS JOIN "permissions" AS permission
WHERE (
    role."key" IN ('SUPERADMIN', 'ADMIN', 'MANAGER')
    AND permission."key" IN ('payments:read', 'payments:create', 'payments:void', 'payments:refund')
) OR (
    role."key" = 'FRONT_DESK'
    AND permission."key" IN ('payments:read', 'payments:create')
)
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
