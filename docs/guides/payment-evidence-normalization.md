# Payment evidence normalization rollout

The normalized backend stores screenshot provider ownership, format, MIME type,
dimensions, and size only in `PaymentEvidence`. Booking requests and remaining-
balance submissions own evidence before approval; approval adds the payment
link without copying the screenshot. Rejected and superseded proofs remain.
Public/staff response shapes, proof requirements, and permissions are unchanged.

## Release preparation

Migration `20261003020000_normalize_payment_evidence` removes seven proof
columns from each request table. Older backend versions require those columns.
The user controls release publication and Render's manual deployment; automatic
deployment is disabled in `render.yaml`.

1. Publish the verified release and have its build ready for deployment.
2. Stop the API and every other database writer. Keep the service paused until
   the database migration and normalized backend deployment are verified.
3. Confirm the deployed database identity using the configured `DIRECT_URL`.
   Check that this normalization is the only pending migration and that there
   are no unfinished migrations or evidence/payment ownership conflicts.
4. Save a private consistent before-migration snapshot outside the repository,
   including all application records, proof metadata, and migration history.
   Verify snapshot permissions and completeness. Never commit customer exports.
5. Run `npm run prisma:migrate:deploy` using the deployed direct connection.
6. Verify preserved application records and payment history, unchanged existing
   evidence, one evidence row per historical submission, matching approved
   payment links, removed proof columns/compatibility trigger, and schema drift.
7. Deploy the normalized backend, verify liveness/readiness and the release
   version, then verify authorized proof retrieval and read-only payment lists.
   Reopen writes after those checks succeed. Exercise new submissions/approval
   on a dedicated test target, not by inserting demonstration resort records.

The migration locks the request and evidence tables with a five-second lock
wait limit. It aborts on missing/mismatched booking evidence, duplicate provider
ownership, a payment already owning a different proof, or inconsistent approved
payment links. Existing dimension, size, and image-format validation moves onto the shared
evidence table. A failed migration rolls back schema/data changes. If Prisma
records a failed attempt, confirm rollback before using `prisma migrate resolve
--rolled-back 20261003020000_normalize_payment_evidence` and retrying.

## Recovery

If deployment cannot complete, keep writes paused. Run
`docs/database-recovery/restore-payment-proof-columns.sql` against the confirmed
same database before restoring an older backend. This transaction reconstructs
all fourteen legacy fields from evidence, restores their required/unique
constraints, and installs compatibility triggers for both request types.
Shared evidence records and new ownership columns remain intact.

The script aborts if any request lacks evidence. It is intended for a database
where normalization succeeded; inspect the actual schema before running it.
It does not rewrite Prisma migration history or undo financial records.
An older backend can read/write the restored fields; compatibility triggers
synchronize shared evidence and approved payment links. Follow recovery with an
explicit forward migration for the restored columns/triggers before releasing
the normalized backend again. Do not rerun the already applied migration or
mark a successful migration as rolled back.

## Local verification

The approved isolated PostgreSQL container applied all 41 migrations and ran
normalized fixtures across all 59 application tables. All status coverage
checks passed. Database copies verified ownership constraints, preservation of
existing evidence and ledger records, submission backfill, migration rejection
and rollback, and recovery synchronization. The migration was also applied to the confirmed deployed database during the
confirmed write pause. Private snapshots verified unchanged ledger history,
eight unchanged existing evidence records, and four backfilled submission proofs.
All 41 migrations are applied with no schema drift. Normalized backend deployment
and live proof-read verification remain pending the user-controlled Render release.
No demonstration seed/reset or provider operation ran on the deployed database.
