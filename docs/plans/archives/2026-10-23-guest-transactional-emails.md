# Guest transactional email implementation — 2026-10-23

Implemented locally: one branded, table-based HTML/plain-text renderer, copy
for all 29 existing guest notification events, a focused booking-management
OTP variation, and a local preview gallery. The existing publisher text
snapshot data, subjects, recipient decisions, outbox/retry/idempotency behavior,
security checks, and business transitions remain intact. No schema,
environment, secrets, live database, deployments, or real email sends changed.

The [email guide](../../guides/transactional-emails.md) documents design tokens,
data availability, event mappings, components, previews, and limitations.

Local verification:

- Full Jest unit suite: 77 suites, 832 tests passed; the final publisher fan-out assertions also passed in a focused 14-test run.
- Production build and preview generation passed; 32 fixtures generated.
- Repository ESLint passed.
- Text/button/status color pairs checked at 5.29:1 or better contrast; `git diff --check` passed.
- Broad `tsc --noEmit` reports existing errors in untouched accommodation,
  equipment/rental, guest, reservation, and Swagger/HRIS test files. The
  production build excludes those test fixtures; the new email code compiles.
- No browser surface was connected, so desktop/mobile gallery views were
  generated but not visually inspected. Actual Gmail/Outlook/Apple Mail,
  provider delivery and inbox receipt remain unverified.

No rollout was performed. Existing notification flags and Resend sender/API
configuration are still required at runtime.
