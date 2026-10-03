-- CreateTable
CREATE TABLE "notification_events" (
    "id" UUID NOT NULL,
    "deduplication_key" VARCHAR(255) NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "resource_type" VARCHAR(50) NOT NULL,
    "resource_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "message" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_notifications" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "required_permission" VARCHAR(100),
    "staff_scope_id" UUID,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_email_deliveries" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "recipient" VARCHAR(320) NOT NULL,
    "sender" VARCHAR(320) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_id" UUID,
    "lease_until" TIMESTAMPTZ(3),
    "accepted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_email_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notification_events_deduplication_key_key" ON "notification_events"("deduplication_key");

-- CreateIndex
CREATE INDEX "staff_notifications_user_id_read_at_created_at_idx" ON "staff_notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "staff_notifications_event_id_user_id_key" ON "staff_notifications"("event_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_email_deliveries_event_id_key" ON "notification_email_deliveries"("event_id");

-- CreateIndex
CREATE INDEX "notification_email_deliveries_status_next_attempt_at_idx" ON "notification_email_deliveries"("status", "next_attempt_at");

-- AddForeignKey
ALTER TABLE "staff_notifications" ADD CONSTRAINT "staff_notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notification_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_notifications" ADD CONSTRAINT "staff_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_notifications" ADD CONSTRAINT "staff_notifications_staff_scope_id_fkey" FOREIGN KEY ("staff_scope_id") REFERENCES "staff_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_email_deliveries" ADD CONSTRAINT "notification_email_deliveries_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notification_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_email_deliveries"
ADD CONSTRAINT "notification_email_delivery_state_check" CHECK (
    "status" IN ('PENDING', 'SENDING', 'ACCEPTED', 'FAILED')
    AND "attempts" BETWEEN 0 AND 6
    AND (("status" = 'SENDING' AND "lease_id" IS NOT NULL AND "lease_until" IS NOT NULL)
        OR ("status" <> 'SENDING' AND "lease_id" IS NULL AND "lease_until" IS NULL))
    AND (("status" = 'ACCEPTED' AND "accepted_at" IS NOT NULL)
        OR ("status" <> 'ACCEPTED' AND "accepted_at" IS NULL))
);
