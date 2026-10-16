BEGIN;

ALTER TABLE "checkout_holds"
  DROP CONSTRAINT "checkout_holds_reference_check",
  ADD CONSTRAINT "checkout_holds_reference_check" CHECK (
    "reference" ~ '^(HOLD|STAFF-HOLD)-[A-F0-9]{16}$'
  );

COMMIT;
