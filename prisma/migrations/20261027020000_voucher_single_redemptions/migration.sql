BEGIN;

LOCK TABLE "vouchers", "checkout_holds", "booking_payment_requests", "reservations", "booking_revisions" IN SHARE ROW EXCLUSIVE MODE;

CREATE TYPE "VoucherRedemptionStatus" AS ENUM ('HELD', 'CONSUMED', 'RELEASED');
CREATE TABLE "voucher_redemptions" (
  "id" UUID NOT NULL,
  "voucher_id" UUID NOT NULL,
  "status" "VoucherRedemptionStatus" NOT NULL,
  "checkout_hold_id" UUID,
  "reservation_id" UUID,
  "booking_change_id" UUID,
  "held_at" TIMESTAMPTZ(3),
  "consumed_at" TIMESTAMPTZ(3),
  "released_at" TIMESTAMPTZ(3),
  "release_reason" VARCHAR(500),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "voucher_redemptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "voucher_redemptions_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "voucher_redemptions_checkout_hold_id_fkey" FOREIGN KEY ("checkout_hold_id") REFERENCES "checkout_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "voucher_redemptions_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "voucher_redemptions_booking_change_id_fkey" FOREIGN KEY ("booking_change_id") REFERENCES "booking_changes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "voucher_redemptions_state_valid" CHECK (
    ("status" = 'HELD' AND "checkout_hold_id" IS NOT NULL AND "held_at" IS NOT NULL AND "reservation_id" IS NULL AND "booking_change_id" IS NULL AND "consumed_at" IS NULL AND "released_at" IS NULL AND "release_reason" IS NULL) OR
    ("status" = 'CONSUMED' AND "reservation_id" IS NOT NULL AND "consumed_at" IS NOT NULL AND "released_at" IS NULL AND "release_reason" IS NULL AND ("checkout_hold_id" IS NULL OR "held_at" IS NOT NULL)) OR
    ("status" = 'RELEASED' AND "checkout_hold_id" IS NOT NULL AND "held_at" IS NOT NULL AND "reservation_id" IS NULL AND "booking_change_id" IS NULL AND "consumed_at" IS NULL AND "released_at" IS NOT NULL AND "release_reason" IS NOT NULL AND length(trim("release_reason")) > 0)
  ),
  CONSTRAINT "voucher_redemptions_time_valid" CHECK (
    ("consumed_at" IS NULL OR "held_at" IS NULL OR "consumed_at" >= "held_at") AND
    ("released_at" IS NULL OR "held_at" IS NULL OR "released_at" >= "held_at")
  )
);
CREATE UNIQUE INDEX "voucher_redemptions_checkout_hold_id_key" ON "voucher_redemptions"("checkout_hold_id");
CREATE UNIQUE INDEX "voucher_redemptions_one_claim_per_code" ON "voucher_redemptions"("voucher_id") WHERE "status" IN ('HELD', 'CONSUMED');
CREATE INDEX "voucher_redemptions_voucher_id_status_idx" ON "voucher_redemptions"("voucher_id", "status");
CREATE INDEX "voucher_redemptions_reservation_id_idx" ON "voucher_redemptions"("reservation_id");
CREATE INDEX "voucher_redemptions_booking_change_id_idx" ON "voucher_redemptions"("booking_change_id");

WITH historical_uses AS (
  SELECT r."id" AS reservation_id, r."created_at" AS used_at, r."voucher_snapshot"->>'id' AS voucher_id
  FROM "reservations" r WHERE r."voucher_snapshot" IS NOT NULL
  UNION ALL
  SELECT br."reservation_id", br."created_at", br."before" #>> '{pricing,voucher,id}'
  FROM "booking_revisions" br
  UNION ALL
  SELECT br."reservation_id", br."created_at", br."after" #>> '{pricing,voucher,id}'
  FROM "booking_revisions" br
), first_use AS (
  SELECT DISTINCT ON (v."id") v."id" AS voucher_id, u.reservation_id, u.used_at
  FROM historical_uses u JOIN "vouchers" v ON v."id"::text = u.voucher_id
  ORDER BY v."id", u.used_at, u.reservation_id
)
INSERT INTO "voucher_redemptions" ("id", "voucher_id", "status", "reservation_id", "consumed_at", "created_at")
SELECT gen_random_uuid(), voucher_id, 'CONSUMED', reservation_id, used_at, used_at FROM first_use;

DO $$
BEGIN
  IF EXISTS (
    SELECT v."id" FROM "checkout_holds" h
    JOIN "vouchers" v ON v."id"::text = h."booking_snapshot" #>> '{pricing,voucher,id}'
    LEFT JOIN "booking_payment_requests" p ON p."checkout_hold_id" = h."id"
    WHERE (h."status" = 'ACTIVE' AND h."expires_at" > CURRENT_TIMESTAMP) OR p."status" = 'PENDING_REVIEW'
    GROUP BY v."id" HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Single-use voucher migration found duplicate outstanding holds for a code. Resolve those checkout holds or pending payment requests before retrying; no redemption history was changed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "checkout_holds" h
    JOIN "vouchers" v ON v."id"::text = h."booking_snapshot" #>> '{pricing,voucher,id}'
    JOIN "voucher_redemptions" vr ON vr."voucher_id" = v."id" AND vr."status" = 'CONSUMED'
    LEFT JOIN "booking_payment_requests" p ON p."checkout_hold_id" = h."id"
    WHERE (h."status" = 'ACTIVE' AND h."expires_at" > CURRENT_TIMESTAMP) OR p."status" = 'PENDING_REVIEW'
  ) THEN
    RAISE EXCEPTION 'Single-use voucher migration found an outstanding hold for a code already used by a reservation. Resolve the checkout hold or pending payment request before retrying; no redemption history was changed.';
  END IF;
END $$;

INSERT INTO "voucher_redemptions" ("id", "voucher_id", "status", "checkout_hold_id", "held_at", "created_at")
SELECT gen_random_uuid(), v."id", 'HELD', h."id", h."created_at", h."created_at"
FROM "checkout_holds" h
JOIN "vouchers" v ON v."id"::text = h."booking_snapshot" #>> '{pricing,voucher,id}'
LEFT JOIN "booking_payment_requests" p ON p."checkout_hold_id" = h."id"
WHERE ((h."status" = 'ACTIVE' AND h."expires_at" > CURRENT_TIMESTAMP) OR p."status" = 'PENDING_REVIEW')
AND NOT EXISTS (
  SELECT 1 FROM "voucher_redemptions" vr
  WHERE vr."voucher_id" = v."id" AND vr."status" IN ('HELD', 'CONSUMED')
);

INSERT INTO "voucher_redemptions" ("id", "voucher_id", "status", "checkout_hold_id", "held_at", "released_at", "release_reason", "created_at")
SELECT gen_random_uuid(), v."id", 'RELEASED', h."id", h."created_at",
  GREATEST(COALESCE(p."reviewed_at", h."expired_at", h."expires_at", CURRENT_TIMESTAMP), h."created_at"),
  'Historical checkout attempt before single-use vouchers', h."created_at"
FROM "checkout_holds" h
JOIN "vouchers" v ON v."id"::text = h."booking_snapshot" #>> '{pricing,voucher,id}'
LEFT JOIN "booking_payment_requests" p ON p."checkout_hold_id" = h."id"
WHERE (h."status" = 'EXPIRED' OR (h."status" = 'ACTIVE' AND h."expires_at" <= CURRENT_TIMESTAMP) OR p."status" = 'REJECTED')
AND NOT EXISTS (SELECT 1 FROM "voucher_redemptions" vr WHERE vr."checkout_hold_id" = h."id");

CREATE FUNCTION "protect_voucher_redemption_history"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Voucher redemption history cannot be deleted';
  END IF;
  IF OLD."status" <> 'HELD' OR NEW."status" NOT IN ('CONSUMED', 'RELEASED') THEN
    RAISE EXCEPTION 'Voucher redemption can only transition from HELD to CONSUMED or RELEASED';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."voucher_id" IS DISTINCT FROM OLD."voucher_id"
     OR NEW."checkout_hold_id" IS DISTINCT FROM OLD."checkout_hold_id" OR NEW."held_at" IS DISTINCT FROM OLD."held_at"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'Voucher redemption origin is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "voucher_redemptions_protect_history" BEFORE UPDATE OR DELETE ON "voucher_redemptions"
FOR EACH ROW EXECUTE FUNCTION "protect_voucher_redemption_history"();

COMMIT;
