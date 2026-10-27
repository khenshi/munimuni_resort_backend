# Voucher and Booking Discount Plan

Status: local implementation and development migration complete; one-time
redemption extension is implemented; full E2E verification remains pending.

Date: 2026-10-27

## Implementation checkpoint

The local implementation now includes the voucher catalog and staff lifecycle,
server-side discount calculation after seasonal pricing, version-5 snapshot
evidence, reservation persistence, quote/hold/walk-in/payment-review wiring,
amendment propagation, RBAC/audit entries, focused tests, and the frontend
integration guide. It now also includes single-use redemption history,
transactional hold claims/releases, permanent consumption, and staff
redemption-state responses.

The original discount v1 defaults were one code per booking with no redemption
limits,
redemption-window validity, positive final totals only, explicit voucher removal
with `null`, preservation/revalidation of an existing voucher during an
amendment, and exclusion of non-nightly extras from `PER_NIGHT` discounts.
The one-time redemption extension now reserves codes during active holds and
consumes them permanently on successful booking completion.

Development migration deployment is complete; affected E2E verification remains
pending.

## Verification checkpoint

- `npx prisma validate` passed.
- `npm run format:check` passed.
- `npm run lint` passed.
- `npm run build` passed.
- Focused voucher, redemption, snapshot, reservation, hold, payment-review,
  walk-in, and booking-management tests passed: 13 suites, 179 tests.
- Full Jest and E2E commands currently exit with code 139 before reporting test
  results in this environment; they are not treated as passing.
- `npx prisma migrate deploy` applied `20261027010000_vouchers` to the
  configured development Neon database.
- `npx prisma migrate deploy` applied `20261027020000_voucher_single_redemptions`
  to the configured development Neon database.
- `npx prisma migrate status` reports the database schema is up to date.

## Requested one-time redemption extension

Status: implemented locally and migrated to the development database.

The requested rule is that every voucher code is a single-use bearer code.
Multiple codes may have identical discount rules, dates, package targets, and
display names; they remain separate voucher records with different codes. A
campaign/group model is not required for correctness.

### Redemption semantics

- A quote or amendment preview validates a code but never consumes it.
- Creating a customer or staff checkout hold reserves the code while the hold
  is active. A second active hold cannot reserve the same code.
- Hold cancellation, expiry, or payment-proof rejection releases the temporary
  reservation so the code can be tried again.
- Successful payment-review conversion, staff-hold completion, or walk-in
  creation consumes the code permanently in the same transaction as the
  reservation/payment outcome.
- A later cancellation, refund, or failed operational check does not restore a
  consumed code. This matches the requested “used once” rule.
- An amendment that keeps the existing voucher reuses its consumed redemption
  and does not consume another code. A replacement code is claimed only when
  the amendment is approved; if it was taken after preview, approval returns a
  conflict and the amendment must be previewed again.
- Explicit voucher removal does not restore the previously consumed code.

The implementation must lock the voucher row inside the committing transaction
before checking or changing redemption state. Idempotent retries must return
the original result without creating a second redemption.

### Catalog creation

The existing create route can already create multiple codes with the same
details. Add a protected batch-creation operation only if the staff frontend
needs one-click generation for a set such as ten 50%-off codes. The batch
operation should accept a shared voucher definition, a bounded count, and a
reason; generate unique codes server-side; create them in one transaction; and
return each code once for staff delivery. It must not create a shared usage
counter or weaken per-code uniqueness.

### Data model and constraints

Add a `VoucherRedemption` model and migration with:

- `voucherId` and immutable voucher linkage;
- `HELD`, `CONSUMED`, and `RELEASED` status;
- optional checkout-hold, reservation, and amendment/change references;
- held, consumed, and released timestamps plus a release reason; and
- append-only attempt history for audit and reconciliation.

Use database-enforced partial unique indexes so a voucher has at most one
active (`HELD`) or permanent (`CONSUMED`) redemption. Released attempts remain
historical and do not block a later hold. The service must still lock the
voucher row before creating or transitioning a redemption; constraints are the
last concurrency authority.

Do not add a mutable `usageCount` field. Do not delete redemption history, and
do not allow staff to reset a consumed code. Deactivation remains separate from
redemption state.

### Integration points

Update the shared redemption service and these transaction boundaries:

1. Public/staff checkout-hold creation reserves a code after the snapshot and
   inventory decision succeed.
2. Hold cancellation and `expireStaleCheckoutHolds` release the redemption.
3. Booking-payment-request rejection releases the redemption; approval changes
   it to `CONSUMED` while creating the reservation and payment.
4. Staff checkout-hold completion changes the redemption to `CONSUMED` while
   creating the reservation and payment.
5. Walk-ins create a `CONSUMED` redemption atomically with the reservation.
6. Amendment approval reuses the current redemption for the same code or
   claims a new code for a replacement; preview remains non-consuming.
7. Existing saved snapshots and reservation totals remain authoritative even
   after the voucher is consumed, deactivated, or later edited.

Expose safe redemption state in staff voucher responses and return a distinct
conflict for an already-held or already-consumed code. Customer responses must
not expose redemption internals beyond an actionable invalid/unavailable code
message.

### Tests and verification

Add focused coverage for:

- ten independently generated codes sharing identical rules;
- quote/preview validation without consumption;
- successful hold reservation and idempotent replay;
- expiry, cancellation, and payment rejection release paths;
- payment-review, staff-hold, and walk-in permanent consumption;
- two concurrent attempts where exactly one code claim succeeds;
- amendment preservation, replacement, removal, and stale-preview conflicts;
- cancellation/refund not restoring a consumed code; and
- database partial-index and migration behavior on a disposable development
  database.

Update `docs/frontend-integrations/vouchers.md` with the one-time lifecycle,
batch-generation response handling, unavailable-code errors, and the rule that
the frontend must never mark a code consumed locally.

## Objective

Add server-authoritative voucher discounts for new bookings, staff bookings,
walk-ins, checkout holds, payment-proof review, and booking amendments without
weakening the existing seasonal-price, payment, snapshot, or audit invariants.

The first release should support:

- percentage discounts and fixed PHP discounts;
- package targeting by package type and/or explicit package IDs;
- Basic Day Tour targeting by package identity, never by display name;
- `SUBTOTAL` discounts and `PER_NIGHT` discounts for overnight stays;
- package-only discounts or discounts that also include booking extras; and
- one voucher code per booking with no stacking.

The backend remains the only pricing authority. The frontend submits a code,
displays the server response, and never calculates the discount itself.

## Proposed v1 rules

### Calculation order

1. Resolve package, entrance, and nightly prices, including active seasonal
   package price rules.
2. Build the gross pricing lines and package/entrance/extra subtotals.
3. Select the voucher-eligible lines.
4. Calculate and cap the voucher discount.
5. Return the gross subtotals, discount evidence, discount amount, and final
   payable total.

Seasonal pricing is not replaced by voucher pricing. A voucher discounts the
resolved price; it does not change the package rate or seasonal rule.

### Voucher definition

Each voucher has:

- a normalized unique code and display name;
- `ACTIVE`/`INACTIVE` status;
- `PERCENTAGE` or fixed `AMOUNT` discount type;
- a Decimal value in PHP or percentage points;
- `SUBTOTAL` or `PER_NIGHT` application basis;
- `PACKAGE_ONLY` or `PACKAGE_AND_EXTRAS` charge scope;
- optional package-type eligibility (`DAY_TOUR` or `OVERNIGHT`);
- optional explicit package eligibility, including Basic Day Tour by package ID;
- an optional redemption start and exclusive end timestamp; and
- audit fields and an internal reason for creation or status changes.

Rules to enforce at the trust boundary:

- percentage values are limited to 0–100 and use Decimal arithmetic;
- fixed discounts are positive and never exceed the eligible gross amount;
- `PER_NIGHT` is valid only for overnight pricing;
- one voucher may be applied to a booking and vouchers cannot be stacked;
- inactive or out-of-window vouchers are rejected;
- package-only scope includes package and entrance charges, including Basic
  Day Tour per-guest pricing; and
- booking extras, rentals, post-arrival additional charges, and booking-change
  fees are not discounted unless explicitly included by the selected scope.

For `SUBTOTAL`, the discount is calculated once over the eligible gross
subtotal. For `PER_NIGHT`, each charged overnight night receives its own
discount, with checkout excluded. Percentage results are rounded half-up to
two decimals. Fixed per-night discounts are capped independently at each
night's eligible amount.

The initial implementation should reject a discount that would produce a
zero-total booking. Existing checkout holds, payment requests, walk-ins, and
payment records require positive amounts. Supporting genuinely free bookings
requires a separate no-payment workflow and is outside this plan unless
explicitly approved.

### Extras and nightly allocation

`PACKAGE_AND_EXTRAS + SUBTOTAL` includes all selected booking extras.

For `PACKAGE_AND_EXTRAS + PER_NIGHT`, only extras with a deterministic nightly
quantity (`PER_NIGHT`) can participate in the nightly basis. Flat, per-guest,
and per-quantity extras do not have a date allocation and must either remain
outside the nightly discount or cause the voucher to be rejected. This choice
must be finalized before implementation; the recommended v1 behavior is to
exclude those non-nightly extras from the `PER_NIGHT` basis and document it.

Every discount allocation must be persisted with deterministic rounding and a
remainder allocation so the line allocations sum exactly to the recorded
discount amount.

## Snapshot and financial invariants

The current pricing snapshot supports versions 1–4 and stores gross package,
entrance, extra, and total amounts. Add version 5 with optional voucher and
discount evidence while continuing to parse versions 1–4 as bookings without a
voucher.

Version 5 evidence must include:

- normalized/display voucher identity and the applied rule definition;
- eligibility scope and application basis;
- gross eligible amount;
- discount type, value, and final discount amount;
- deterministic line/night allocations; and
- final payable total.

Keep existing package, entrance, and extra subtotals as gross amounts. Add a
reservation-level `discountAmount` (default zero) and update the pricing check
to enforce:

```text
total_amount = package_subtotal + entrance_subtotal + extras_subtotal - discount_amount
```

with nonnegative gross subtotals, nonnegative discount, and discount no larger
than the eligible gross basis. The same evidence must travel through checkout
holds, booking-payment requests, staff holds, reservation conversion, payment
review, history, and amendments. Discounts must reduce the reservation's
authoritative `totalAmount`; they are not payment or refund ledger entries.

Existing reservations and holds remain immutable after creation or approval.
Deactivating or editing a voucher must not rewrite their saved totals.

## Data and module changes

### Voucher management

Add a `vouchers` feature module following package-price-rule patterns:

- Prisma `Voucher` model with normalized unique code and lifecycle fields;
- explicit package-target relation when selected-package targeting is used;
- Zod DTOs, Swagger examples, service validation, and thin controllers;
- authenticated staff CRUD/list/status routes;
- explicit voucher permissions following existing RBAC conventions; and
- audit records for creation, edits, activation, and deactivation.

Single-redemption behavior is implemented by the redemption ledger above. If
maximum uses or per-email limits are added later, extend that ledger rather
than adding an unprotected mutable counter.

### Shared pricing

Extend the existing reservation pricing seam rather than adding frontend or
controller calculations. The responsible paths are:

- `src/reservations/reservations.service.ts` pricing preparation and quote;
- `src/packages/package-rate-resolver.ts` seasonal gross line resolution;
- `src/reservations/booking-payment-snapshot.ts` version-5 validation;
- reservation and pricing DTO/example files;
- checkout-hold, booking-payment-request, staff-hold, walk-in, and review
  services that consume the saved snapshot; and
- booking-management preview/apply/history code for amendments.

Update hold/payment idempotency fingerprints to include the normalized voucher
code and all voucher-relevant inputs. Saved snapshots, not a later catalog
lookup, must control conversion and approval.

Update revenue and payment-summary consumers so gross reporting, discount
reporting, paid totals, balances, refunds, and completed sales remain
consistent. Do not create fake payment rows for discounts.

## Amendment behavior

The existing reservation keeps its applied voucher snapshot. An amendment
preview must calculate a new proposed snapshot and show the discount delta.

Recommended rule:

- revalidate the voucher against the proposed booking;
- recalculate the discount on the proposed eligible lines;
- if the voucher is now invalid, return a conflict rather than silently
  removing the discount; and
- require an explicit voucher removal/replacement decision before approval.

Whether an expired voucher may remain usable for an already-booked reservation
amendment is an unresolved product decision and must be approved before coding.

## API and frontend workflow

Staff creates or manages vouchers through authenticated voucher routes. Customer
checkout, staff advance bookings, walk-ins, and amendments accept an optional
voucher code only on the server-side pricing/preview request.

Responses must expose:

- gross package/entrance/extra subtotals;
- voucher identity safe for display;
- eligible basis and discount allocations;
- discount amount; and
- final total, balance due, or refund outcome.

The frontend displays these server values and submits the same normalized code
with the final request. It must not infer eligibility from package names or
recalculate percentage/fixed discounts.

Create `docs/frontend-integrations/vouchers.md` when implementation reaches a
complete contract, then update the documentation index and examples.

## Milestones

1. **Finalize rules and contracts**
   - Decide voucher validity semantics: redemption time, stay dates, or both.
   - Decide amendment behavior for expired/invalid existing vouchers.
   - Decide the non-nightly-extra behavior for `PER_NIGHT` vouchers.
   - Confirm whether package-type targeting includes all day tours and whether
     Basic Day Tour is selected only by package ID.
   - Confirm the v1 positive-total restriction versus a separate free-booking
     workflow.

2. **Voucher catalog and governance**
   - Add Prisma models/migration and generated client changes.
   - Add DTOs, service validation, routes, permissions, audit, and Swagger.
   - Add focused tests for normalization, target combinations, status, dates,
     discount bounds, and invalid basis/scope combinations.

3. **Shared discount calculator and snapshot v5**
   - Add deterministic Decimal percentage/fixed calculations and rounding.
   - Apply discounts after seasonal gross resolution.
   - Add line/night allocations and snapshot validation.
   - Preserve version-1–4 compatibility and update reservation constraints.
   - Add unit tests for Basic Day Tour, fixed day tours, overnight mixed rates,
     package-only, package-plus-extras, caps, and zero-total rejection.

4. **Booking and payment integration**
   - Integrate quote, customer checkout holds, staff holds, walk-ins, booking
     payment requests, proof review, and reservation conversion.
   - Update fingerprints, idempotency, payment amounts, balances, and examples.
   - Verify the saved snapshot is used without recalculation during approval.

5. **Amendments and financial history**
   - Integrate public/staff amendment previews and approval.
   - Preserve historical voucher evidence and calculate balance/refund deltas.
   - Reject silent discount removal and cover stale preview/version conflicts.
   - Add regression coverage for payment summary, refunds, revenue, and
     completed booking sales.

6. **Contract documentation and release verification**
   - Add the frontend voucher guide and update documentation indexes.
   - Run Prisma validation/generation, migration checks, lint, unit tests,
     build, and affected E2E suites.
   - Verify migrations and constraints against an explicitly approved
     disposable development database.
   - Perform a focused deep review before release because this changes money
     calculations and payment/refund outcomes.

7. **One-time redemption extension (implemented)**
   - Add `VoucherRedemption` states, relations, partial unique indexes, and
     append-only audit history.
   - Reserve codes at hold creation, release them on abandoned/rejected flows,
     and consume them atomically on successful booking/payment completion.
   - Cover walk-ins, staff holds, payment review, idempotency, amendments, and
     concurrent claims.
   - Add bounded batch code generation when the staff frontend needs it.
   - Update staff/customer contracts and the frontend integration guide.

## Important files and test surfaces

- `prisma/schema.prisma` and a new migration;
- `src/reservations/reservations.service.ts`;
- `src/reservations/booking-payment-snapshot.ts` and its specs;
- `src/packages/package-rate-resolver.ts` and pricing specs;
- reservation, booking-management, checkout-hold, walk-in, payment-request,
  and payment-review DTO/service/example files;
- `src/payments/payment-summary.ts` and revenue/completion consumers;
- the voucher redemption service, checkout-hold/payment-review release paths,
  and `VoucherRedemption` migration;
- focused unit specs for reservations, snapshots, holds, walk-ins, booking
  management, payments, redemption concurrency, and revenue; and
- affected reservation, hold, payment-review, booking-management, walk-in,
  and revenue E2E suites.

## Definition of done

The feature is complete only when voucher lifecycle, server-side calculation,
snapshot persistence, positive-payment safety, amendment behavior, payment and
revenue totals, API schemas/examples, frontend documentation, migrations, and
focused verification all agree. The one-time extension is complete only when
redemption claims are transactionally safe and released/consumed across every
booking path. Free-booking behavior remains outside scope.
