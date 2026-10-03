# Milestone 24: Shared payment evidence and development fixtures

Implemented and migrated on 2026-10-03. Current rollout state is in the active
plan. Backend application deployment remains separate.

## Behavior

Client booking-payment requests and optional walk-in screenshots share
`PaymentEvidence`. Request ownership exists before approval and payment
ownership is optional. Approval links the original evidence to the recorded
payment in the same transaction. Walk-ins own evidence through payment only;
rejected requests retain request ownership without a payment. Unique owner
links and an owner-required database check prevent duplicate or ownerless
records. File validation, authenticated media storage, temporary access URLs,
client screenshot/review requirements, and optional walk-in screenshots remain.

Legacy request proof columns are preserved and dual-written during deployment.
A deferred compatibility trigger creates evidence for older backend writes and
synchronizes approved payment links. It runs at transaction completion so new
nested evidence creation does not create duplicates. The migration locks
request writes while backfilling and installing the trigger; a five-second lock
timeout prevents indefinite waiting. Retire compatibility storage only after
all backend instances use the new model.

## Seed coverage

Client request fixtures create shared evidence, including approved payment
links and rejected/reconciliation requests. Walk-in fixtures cover cash without
email, online with an optional screenshot and extras, online reference-only
with complete occupants, and a fully assigned overnight cash booking. All are
fully paid and confirmed; fixture creation does not check guests in. Reruns skip
existing fixture bookings/payments. Production-mode demo fixtures are rejected;
production bootstrap skips demo data. Seeded media metadata is synthetic and
does not upload private files to Cloudinary.

## Deployed database update

The user confirmed the deployed database as development but asked that it be
treated as production resort data. A private consistent pre-migration snapshot
was saved outside the repository. The two pending walk-in/shared-evidence
migrations were deployed without resetting data or running demo fixtures.

Post-migration read-only verification compared all 58 previous application
tables against the snapshot. Existing rows were preserved, allowing only the
new reservation booking-type classification. Eight request proofs were
backfilled with unchanged storage metadata and submission times; one approved
request linked to its existing payment. No image bytes were uploaded/deleted.
The compatibility trigger is present, both migrations are recorded as applied,
and Prisma schema comparison reports no drift. Before/after snapshots remain
private outside the repository.

## Verification and remaining work

- Lint, build, schema validation, and source/seed type checks passed.
- 518 unit tests across 58 suites and 168 HTTP E2E tests across 28 suites passed.
- Live checks verified migration application, existing data preservation,
  evidence metadata/payment links, and schema alignment.
- Complete live workflow/concurrency and Cloudinary operation were not tested.
- Backend application deployment and staff frontend remain pending. No commit
  or push was performed.
