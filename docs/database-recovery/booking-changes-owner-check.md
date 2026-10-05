# Booking-changes evidence ownership recovery

The migration `20261004000000_booking_changes` formerly replaced
`payment_evidence_owner_check` with a predicate that excluded evidence owned
only by a payment submission. Pending and rejected submissions legitimately
have no payment link. The corrected predicate preserves those records and
allows refund ownership only when all other ownership columns are null.
The separate request-owner constraint continues to disallow simultaneous
booking-request and payment-submission ownership.

## Inspect before recovery

Use a backup and a write pause for the target database. Inspect its migration
history and schema without exporting private evidence metadata:

```sql
SELECT migration_name, started_at, finished_at, rolled_back_at, applied_steps_count
FROM _prisma_migrations
WHERE migration_name >= '20261003040000_notifications'
ORDER BY started_at;

SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = 'public.payment_evidence'::regclass;

SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND ((table_name = 'reservations' AND column_name = 'booking_version')
    OR (table_name = 'payment_evidence' AND column_name = 'refund_id'));

SELECT to_regclass('public.booking_changes'),
       to_regclass('public.booking_settlements'),
       to_regclass('public.booking_financial_adjustments');
```

Compare all objects against the complete migration, including indexes, foreign
keys, triggers, permission grants and initial revision snapshots. Do not infer
completion from table existence or `applied_steps_count` alone.

## Select recovery from the observed state

- If the failed migration left no schema or data changes, mark its failed
  attempt rolled back, then deploy the corrected migration.
- If some steps persisted, prepare a reviewed transaction containing only the
  missing steps from the corrected migration. Complete and verify the entire
  migration before marking it applied, then deploy remaining migrations.
- If this migration already succeeded in another environment, changing this
  file does not update that database's constraint. Apply the corrected
  constraint there through a separately reviewed reconciliation.

Do not blindly rerun the migration or mark it applied. Do not delete evidence,
reset the database, or fabricate payment links to satisfy the faulty predicate.
The correction requires no evidence-row changes.

Prisma's official [failed-migration recovery guide](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/patching-and-hotfixing#failed-migration)
describes rollback/retry and manual completion followed by migration resolution.

After recovery, verify migration status, ownership constraints, preserved row
counts and authenticated reservation/payment-submission listing. Keep live
endpoint verification separate from local regression results.

## Disposable PostgreSQL regression

Run against a dedicated container labelled `codex.evidence-owner-test=true`
with database `evidence_owner_test` and user `postgres`:

```sh
EVIDENCE_OWNER_TEST_CONTAINER=<container-name> node --test tests/payment-evidence-owner.test.mjs
```

The test uses temporary tables and rolls back every successful test transaction.
It reproduces the faulty constraint on existing evidence and validates the
corrected migration predicate across every ownership combination.
