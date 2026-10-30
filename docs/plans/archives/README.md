# Archived Plans and Milestones

This directory contains implemented milestone records and finished or
historical planning documents. It is intentionally outside the active-plan
path so agents can work from `../current.md` without loading old plans.

- [Revenue, completed sales and guest booking fees](./2026-10-05-revenue-sales-guest-fees.md) — 2026-10-05 backend implementation, local verification and rollout notes

- [Completed backend work](./2026-10-16-completed-backend-work.md) — payment deadline removal, deactivation reasons, receiving accounts and application caching; archived 2026-10-16

- [Customer checkout holds and staff advance booking](./2026-10-17-customer-checkout-holds-and-staff-advance-booking.md) — completed timed customer checkout and protected staff hold/completion implementation, verification and performance observations; archived 2026-10-17

- [Housekeeping material in-use and consumption tracking](./2026-10-18-housekeeping-material-in-use-tracking.md) — available/in-use balances, room and processing holdings, movement workflows, concurrency verification, and development reset; archived 2026-10-18

- [Package price rules](./2026-10-27-package-price-rules.md) — package-specific period and weekday pricing, immutable breakdowns, and disposable database verification; archived 2026-10-27

- [Voucher and booking discounts](./2026-10-27-voucher-booking-discounts.md) — voucher catalog, server-side discounts, immutable pricing snapshots, single-use redemption claims, booking integrations, and frontend contract; archived 2026-10-28

- [Voucher remediation and release hardening](./2026-10-28-voucher-remediation-release-hardening.md) — payment-proof release, public/staff error boundaries, snapshot evidence, gross/discount revenue reporting, stale redemption reconciliation, and Neon verification; archived 2026-10-28

- [HRIS attendance workflow and authority hardening](./2026-10-29-hris-attendance-authority.md) — attendance/correction workflow, leave approval, authority boundaries, request history, duty release, and focused verification; archived 2026-10-29

- [HRIS contract cleanup](./2026-10-29-hris-contract-cleanup.md) — required leave reasons, leave-type removal, `extraMinutes` removal, contract updates, and verification record; archived 2026-10-29

- [Booking changes: payment-gated amendments, refund timing, and cancellations](./2026-10-30-booking-changes-payment-gated-amendments.md) — cutoff eligibility, payment-gated amendments, temporary inventory holds, refund timing, cancellation settlements, and deployed contract verification; archived 2026-10-30

## Completed milestone records

- [Guest transactional emails](./2026-10-23-guest-transactional-emails.md) — shared guest HTML/text templates and local preview verification; archived 2026-10-23
- [Single-device offline installation](./2026-10-23-single-device-offline-installation.md) — local PostgreSQL/media providers, disabled email workflows, Docker deployment, backup/recovery, and acceptance evidence; archived 2026-10-23

The numbered files are the final implementation records for Milestones 1–22:

1. [Application foundation](./01-application-foundation.md)
2. [Staff identity persistence](./02-staff-identity-persistence.md)
3. [Staff authentication](./03-staff-authentication.md)
4. [Staff account administration](./04-staff-account-administration.md)
5. [Audit logging](./05-audit-logging.md)
6. [Role and permission administration](./06-role-permission-administration.md)
7. [Accommodation inventory](./07-accommodation-inventory.md)
8. [Packages](./08-packages.md)
9. [Equipment inventory](./09-equipment-inventory.md)
10. [Reservations and unit assignment](./10-reservations.md)
11. [Media and profile images](./11-media-and-profile-images.md)
12. [Guest profiles and occupants](./12-guest-profiles-and-occupants.md)
13. [Payments and balances](./13-payments-and-balances.md)
14. [Reservation deposits and payment proofs](./14-reservation-deposits-and-payment-proofs.md)
15. [Check-in, active stay, and check-out](./15-check-in-active-stay-and-check-out.md)
16. [On-site equipment rentals](./16-on-site-equipment-rentals.md)
17. [Booking extras](./17-booking-extras.md)
18. [Accommodation unit auto-provisioning](./18-accommodation-unit-auto-provisioning.md)
19. [Housekeeping](./19-housekeeping.md)
20. [Housekeeping materials inventory](./20-housekeeping-materials-inventory.md)
21. [Staff and HRIS without payroll](./21-staff-and-hris.md)
22. [Housekeeping staff assignments](./22-housekeeping-staff-assignments.md)
23. [Walk-in bookings](./23-walk-in-bookings.md)
24. [Shared payment evidence](./24-shared-payment-evidence.md)

## Historical plan records

- [Testing database reset implementation](./testing-database-reset.md) —
  guarded reset, photo preservation, fixture coverage, and live execution record

Files prefixed with `plan-` preserve the original approved plans and decision
logs for Milestones 10–16, including the payment-first prerequisite. The three
frontend transition records are also retained here as historical rollout notes.
The later combined non-production rollout/readiness plan was deferred while
booking extras became the active backend milestone and resumed after Milestone 17. Booking extras, housekeeping, and housekeeping materials now have their
current contracts documented in the frontend integration guide:

- [Payment-first transition](./payment-first-frontend-transition.md)
- [Stay workflow transition](./stay-workflow-frontend-transition.md)
- [Equipment rental transition](./equipment-rental-frontend-transition.md)

Use current Swagger and the canonical
[frontend integration guides](../../frontend-integrations/) for present API
behavior; archived plans are historical context, not active instructions.

- [Milestone 25: Seed consolidation](./25-seed-consolidation.md) — one operational reset file and separate foundation/account seeds.
