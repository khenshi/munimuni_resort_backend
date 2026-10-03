CREATE TABLE "password_recoveries" (
  "user_id" UUID NOT NULL,
  "challenge_id" UUID NOT NULL,
  "otp_hash" VARCHAR(64),
  "otp_expires_at" TIMESTAMPTZ(3),
  "delivered_at" TIMESTAMPTZ(3),
  "reset_token_hash" VARCHAR(64),
  "reset_expires_at" TIMESTAMPTZ(3),
  "last_sent_at" TIMESTAMPTZ(3) NOT NULL,
  "window_started_at" TIMESTAMPTZ(3) NOT NULL,
  "send_count" INTEGER NOT NULL,
  "failed_attempts" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "password_recoveries_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "password_recoveries_counters_check" CHECK ("send_count" >= 0 AND "failed_attempts" >= 0)
);
CREATE UNIQUE INDEX "password_recoveries_reset_token_hash_key" ON "password_recoveries"("reset_token_hash");
ALTER TABLE "password_recoveries" ADD CONSTRAINT "password_recoveries_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
