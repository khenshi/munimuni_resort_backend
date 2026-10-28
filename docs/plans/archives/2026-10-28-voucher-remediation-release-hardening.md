# Voucher Remediation and Release Hardening Plan

Status: complete; implementation and release verification recorded below.

Date: 2026-10-28

## Decisions

- Include all findings from the voucher implementation review.
- Add gross sales and discount reporting to the revenue API in this plan.
- Use the configured development Neon database for migration, constraint, and
  concurrency verification. Never run these checks against production.
- Keep voucher batch generation out of scope unless the staff frontend later
  requires it.

## Context

The voucher catalog, server-side pricing, version-5 snapshots, redemption
claims, booking integrations, amendments, RBAC, audit coverage, and frontend
guide are implemented and archived in
[`2026-10-27-voucher-booking-discounts.md`](./archives/2026-10-27-voucher-booking-discounts.md).

The review found release-blocking lifecycle and contract gaps. The existing
implementation must remain server-authoritative, transactional, Decimal-based,
and compatible with snapshots and reservations from versions 1–4.

## Findings in scope

### 1. Release vouchers after immediately rejected payment proofs

An active checkout hold with a voucher can receive an amount-mismatched proof.
The payment request becomes `REJECTED` and inventory is released, but the
voucher redemption currently remains `HELD` after the hold becomes `CONVERTED`.

Required changes:

- release the voucher in the immediate rejection branch;
- preserve idempotent replay behavior;
- cover amount mismatch and already-expired proof paths; and
- ensure release is append-only and reasoned.

### 2. Hide redemption internals from customer responses

Public quote, checkout-hold, and guest amendment flows must return one generic
invalid/unavailable voucher response. Staff workflows may retain distinct
`VOUCHER_ALREADY_HELD`, `VOUCHER_ALREADY_CONSUMED`, and
`VOUCHER_UNAVAILABLE` codes.

Required changes:

- pass flow context to pricing/redemption validation or map errors at the
  public boundary;
- preserve actionable HTTP conflict behavior; and
- add public versus staff contract tests.

### 3. Strengthen version-5 discount evidence validation

Version-5 validation currently checks gross-minus-discount arithmetic but does
not prove that the discount is within the voucher's eligible scope.

Required changes:

- validate voucher rule evidence and package applicability;
- recompute eligible package, entrance, extra, and nightly amounts from the
  saved snapshot;
- require allocation amounts to be nonnegative, capped by eligible amounts,
  date-valid, and exactly summed;
- require complete discount evidence whenever a voucher is present; and
- preserve positive-total enforcement in every payment workflow.

The database reservation total constraint remains necessary, but application
validation must protect the voucher-specific eligibility basis.

### 4. Add gross and discount reporting

Revenue reporting currently exposes collected/net amounts and completed net
sales but cannot distinguish a discounted booking from a lower-priced booking.

Required changes:

- expose gross booking sales and voucher discount totals in the completed-sales
  response;
- preserve net booking sales, rental sales, cash movements, refunds, and
  retained cancellation fees;
- define whether gross sales include booking extras and approved financial
  adjustments, then apply the definition consistently; and
- add summary/sales tests with discounted and non-discounted reservations.

Do not create payment or refund ledger rows for discounts.

### 5. Persist deterministic line/night allocation evidence

Current allocations are aggregate subtotal or date-level records. They do not
identify package, entrance, or extra lines.

Required changes:

- add stable allocation identity/type fields for package, entrance, extra, or
  nightly allocations; or document and obtain approval for an explicitly
  aggregate evidence contract;
- retain deterministic Decimal rounding and remainder allocation; and
- update snapshot schemas, responses, examples, frontend documentation, and
  tests together.

### 6. Verify PostgreSQL authority and concurrency

Mocked unit tests do not prove the partial unique index, history trigger,
migration backfill, or concurrent claim behavior.

Required changes:

- run the voucher migrations and status checks against the configured
  development Neon database;
- verify the partial unique index permits one active/permanent claim and
  allows released history;
- run concurrent hold claims and assert exactly one succeeds;
- verify rejection, expiry, cancellation, approval, walk-in, and amendment
  transitions against real PostgreSQL; and
- capture safe verification evidence without exporting secrets or customer data.

### 7. Keep staff redemption state current after expiry
Voucher list/detail responses can show `HELD` after the associated checkout
hold has expired until another workflow performs lazy cleanup.

Required changes:

- reconcile stale holds before staff redemption-state responses, or add a
  bounded scheduled/reconciliation path;
- keep cleanup idempotent and lock-safe; and
- add a response test for an expired hold.

## Implementation order

1. Fix immediate payment-proof rejection release and add focused regression
   tests.
2. Add public/staff voucher error mapping without weakening staff diagnostics.
3. Harden version-5 snapshot and allocation schemas, then update calculator
   evidence and contract examples.
4. Add revenue gross/discount fields and regression tests.
5. Add stale redemption reconciliation and tests.
6. Run focused unit tests, full Jest, lint, formatting, and build.
7. Run Prisma validation, migration/status checks, real Neon constraint and
   concurrency verification, and affected E2E tests.
8. Update `docs/frontend-integrations/vouchers.md` and this plan with final
   contract and verification evidence.

## Implementation record

All seven findings were implemented:

- Immediate amount-mismatch and late-proof rejection now releases the related
  held voucher in the same transaction, with idempotent, reasoned history.
- Public pricing, checkout holds, and guest amendment flows use a generic
  unavailable-voucher response; staff flows retain distinct redemption-state
  diagnostics.
- Version-5 snapshot validation recomputes voucher eligibility, package,
  entrance, extra, nightly, cap, date, and allocation evidence from the saved
  snapshot. New discount allocations carry stable line identity and type while
  legacy aggregate v5 allocations remain readable only when their totals and
  scope reconcile.
- Revenue sales now expose `bookingGrossSales` and `bookingDiscounts` while
  retaining net booking sales and without creating ledger rows for discounts.
- Staff voucher list/detail reads reconcile expired checkout-hold redemptions
  before returning redemption state.
- `docs/frontend-integrations/vouchers.md` and revenue examples document the
  updated contracts.

## Verification record

- Focused remediation tests: 7 suites, 104 tests passed.
- Full Jest: 90 suites, 996 tests passed.
- Final voucher service regression: 17 tests passed.
- Formatting, lint, build, and `git diff --check` passed.
- `prisma migrate status` against the configured development Neon database:
  59 migrations found; schema up to date.
- A temporary-schema Neon verification passed for the voucher partial unique
  index, history trigger, released-history reuse, and concurrent claim race;
  the temporary schema was removed and a follow-up query confirmed no
  `voucher_verify_*` schemas remained.
- E2E verification passed with the test fixture origin explicitly configured:
  36 suites and 286 tests. Running without that override is environment
  sensitive because the local `.env` lists different development origins than
  the E2E fixtures; no product code change was required.
- No production database, secrets, tokens, or customer exports were used.

## Definition of done

- Rejected payment proofs release temporary voucher claims exactly once.
- Customer responses never disclose held-versus-consumed redemption state.
- Version-5 snapshots cannot discount outside their saved voucher scope.
- Allocation evidence is deterministic, line/night-reconcilable, and exposed
  consistently.
- Revenue reports gross sales, discount totals, net sales, refunds, and cash
  movements without fake ledger entries.
- PostgreSQL constraints, triggers, migrations, and concurrent claims pass on
  the configured development Neon database.
- Staff voucher state is current after hold expiry.
- Focused tests, full Jest, lint, formatting, build, and affected E2E checks
  pass, or documented environment blockers remain.
- No production database, secrets, tokens, or customer exports are used.
