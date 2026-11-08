ALTER TABLE "payment_refunds"
  ADD COLUMN "payout_account_id" UUID,
  ADD COLUMN "payout_account_snapshot" JSONB;

ALTER TABLE "payment_refunds"
  ADD CONSTRAINT "payment_refunds_payout_account_id_fkey"
    FOREIGN KEY ("payout_account_id")
    REFERENCES "resort_payment_accounts"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_refunds"
  ADD CONSTRAINT "payment_refunds_payout_account_snapshot_check"
  CHECK (
    ("payout_account_id" IS NULL AND "payout_account_snapshot" IS NULL)
    OR (
      "payout_account_id" IS NOT NULL
      AND "payout_account_snapshot" IS NOT NULL
      AND jsonb_typeof("payout_account_snapshot") = 'object'
      AND "payout_account_snapshot"->>'method' IS NOT NULL
      AND "payout_account_snapshot"->>'method' = "method"::text
    )
  );

CREATE INDEX "payment_refunds_payout_account_id_idx"
  ON "payment_refunds"("payout_account_id");
