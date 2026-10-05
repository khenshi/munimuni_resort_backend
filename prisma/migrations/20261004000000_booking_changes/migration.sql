-- DropIndex
DROP INDEX "notification_email_deliveries_event_id_key";

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "booking_version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "payment_refunds" ADD COLUMN     "settlement_id" UUID;

-- AlterTable
ALTER TABLE "payment_evidence" ADD COLUMN     "refund_id" UUID;

-- AlterTable
ALTER TABLE "notification_email_deliveries" ADD COLUMN     "recipient_key" VARCHAR(100) NOT NULL DEFAULT 'guest',
ADD COLUMN     "reviewer_user_id" UUID;

-- CreateTable
CREATE TABLE "booking_management" (
    "reservation_id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "challenge_id" UUID NOT NULL,
    "otp_hash" VARCHAR(64),
    "otp_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "delivered" BOOLEAN NOT NULL DEFAULT false,
    "token_hash" VARCHAR(64),
    "token_expires_at" TIMESTAMPTZ(3),
    "window_started_at" TIMESTAMPTZ(3) NOT NULL,
    "last_sent_at" TIMESTAMPTZ(3) NOT NULL,
    "send_count" INTEGER NOT NULL,
    "failed_attempts" INTEGER NOT NULL,

    CONSTRAINT "booking_management_pkey" PRIMARY KEY ("reservation_id")
);

-- CreateTable
CREATE TABLE "booking_change_previews" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "booking_version" INTEGER NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "proposal" JSONB NOT NULL,
    "guest" BOOLEAN NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "booking_change_previews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_changes" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "status" VARCHAR(30) NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "booking_version" INTEGER NOT NULL,
    "proposal" JSONB NOT NULL,
    "guest_reason" VARCHAR(1000),
    "internal_reason" VARCHAR(1000),
    "guest_message" VARCHAR(1000),
    "actor_user_id" UUID,
    "idempotency_key" UUID NOT NULL,
    "decision_key" UUID,
    "decision_fingerprint" VARCHAR(64),
    "fingerprint" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(3),

    CONSTRAINT "booking_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_revisions" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "actor_user_id" UUID,
    "reason" VARCHAR(1000) NOT NULL,
    "change_id" UUID,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_settlements" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "change_id" UUID NOT NULL,
    "agreed_amount" DECIMAL(12,2) NOT NULL,
    "retained_fee" DECIMAL(12,2) NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_financial_adjustments" (
    "id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "change_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_financial_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "booking_management_token_hash_key" ON "booking_management"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "booking_change_previews_token_hash_key" ON "booking_change_previews"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "booking_changes_idempotency_key_key" ON "booking_changes"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "booking_changes_decision_key_key" ON "booking_changes"("decision_key");

-- CreateIndex
CREATE INDEX "booking_changes_reservation_id_created_at_idx" ON "booking_changes"("reservation_id", "created_at");

-- CreateIndex
CREATE INDEX "booking_changes_status_created_at_idx" ON "booking_changes"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "booking_revisions_reservation_id_version_key" ON "booking_revisions"("reservation_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "booking_settlements_change_id_key" ON "booking_settlements"("change_id");

-- CreateIndex
CREATE INDEX "booking_financial_adjustments_reservation_id_idx" ON "booking_financial_adjustments"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_evidence_refund_id_key" ON "payment_evidence"("refund_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_email_deliveries_event_id_recipient_key_key" ON "notification_email_deliveries"("event_id", "recipient_key");

-- AddForeignKey
ALTER TABLE "payment_refunds" ADD CONSTRAINT "payment_refunds_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "booking_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_evidence" ADD CONSTRAINT "payment_evidence_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "payment_refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_management" ADD CONSTRAINT "booking_management_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_change_previews" ADD CONSTRAINT "booking_change_previews_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_changes" ADD CONSTRAINT "booking_changes_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_revisions" ADD CONSTRAINT "booking_revisions_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_revisions" ADD CONSTRAINT "booking_revisions_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "booking_changes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_settlements" ADD CONSTRAINT "booking_settlements_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_settlements" ADD CONSTRAINT "booking_settlements_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "booking_changes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_financial_adjustments" ADD CONSTRAINT "booking_financial_adjustments_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE payment_evidence DROP CONSTRAINT payment_evidence_owner_check;
ALTER TABLE payment_evidence ADD CONSTRAINT payment_evidence_owner_check CHECK (
 (refund_id IS NOT NULL AND payment_id IS NULL AND booking_payment_request_id IS NULL AND payment_submission_id IS NULL)
 OR (refund_id IS NULL AND (payment_id IS NOT NULL OR booking_payment_request_id IS NOT NULL OR payment_submission_id IS NOT NULL))
);
CREATE UNIQUE INDEX booking_changes_one_open ON booking_changes (reservation_id) WHERE status IN ('PENDING','AWAITING_CONTACT');
ALTER TABLE booking_changes ADD CONSTRAINT booking_changes_values CHECK (
 kind IN ('AMENDMENT','CANCELLATION','REVISION_HOLD') AND status IN ('PENDING','AWAITING_CONTACT','APPROVED','REJECTED','WITHDRAWN','SUPERSEDED') AND source IN ('GUEST','STAFF')
 AND (status <> 'AWAITING_CONTACT' OR kind = 'REVISION_HOLD')
);
ALTER TABLE booking_management ADD CONSTRAINT booking_management_limits CHECK (send_count BETWEEN 1 AND 5 AND failed_attempts BETWEEN 0 AND 5);
ALTER TABLE booking_settlements ADD CONSTRAINT booking_settlement_amounts CHECK (agreed_amount >= 0 AND retained_fee >= 0);
ALTER TABLE booking_changes ADD CONSTRAINT booking_change_actor FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE booking_revisions ADD CONSTRAINT booking_revision_actor FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE notification_email_deliveries ADD CONSTRAINT notification_delivery_reviewer FOREIGN KEY(reviewer_user_id) REFERENCES users(id) ON DELETE RESTRICT;
INSERT INTO booking_revisions (id,reservation_id,version,source,reason,before,after,created_at)
 SELECT gen_random_uuid(),r.id,0,'INITIAL','Initial booking snapshot',snapshot,snapshot,now()
 FROM reservations r CROSS JOIN LATERAL (
 SELECT to_jsonb(r) || jsonb_build_object(
  'extras',COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.position) FROM reservation_extras e WHERE e.reservation_id=r.id),'[]'::jsonb),
  'inclusions',COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.position) FROM reservation_package_inclusions i WHERE i.reservation_id=r.id),'[]'::jsonb),
  'accommodationRequirements',COALESCE((SELECT jsonb_agg(to_jsonb(q)) FROM reservation_accommodation_requirements q WHERE q.reservation_id=r.id),'[]'::jsonb),
  'assignments',COALESCE((SELECT jsonb_agg(to_jsonb(a)) FROM reservation_unit_assignments a JOIN reservation_accommodation_requirements q ON q.id=a.reservation_requirement_id WHERE q.reservation_id=r.id),'[]'::jsonb),
  'additionalCharges',COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM reservation_additional_charges c WHERE c.reservation_id=r.id),'[]'::jsonb)
 ) AS snapshot
 ) initial;
INSERT INTO permissions(id,key,description,created_at) VALUES
 (gen_random_uuid(),'reservations:review_requests','Review guest booking cancellation and amendment requests',now()),
 (gen_random_uuid(),'reservations:amend','Amend bookings and manage revision holds',now()),
 (gen_random_uuid(),'reservations:cancel','Cancel bookings with a required reason',now()) ON CONFLICT(key) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.key IN ('ADMIN','SUPERADMIN') AND p.key IN ('reservations:review_requests','reservations:amend','reservations:cancel') ON CONFLICT DO NOTHING;
CREATE FUNCTION reject_booking_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Booking financial and revision history is immutable'; END; $$;
CREATE TRIGGER booking_revision_immutable BEFORE UPDATE OR DELETE ON booking_revisions FOR EACH ROW EXECUTE FUNCTION reject_booking_history_mutation();
CREATE TRIGGER booking_adjustment_immutable BEFORE UPDATE OR DELETE ON booking_financial_adjustments FOR EACH ROW EXECUTE FUNCTION reject_booking_history_mutation();
CREATE TRIGGER booking_settlement_immutable BEFORE UPDATE OR DELETE ON booking_settlements FOR EACH ROW EXECUTE FUNCTION reject_booking_history_mutation();
