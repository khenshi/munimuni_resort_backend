# Project Documentation

Start with the repository-wide [agent instructions](../AGENTS.md) and the
[current plan](./plans/current.md).

- [Seasonal pricing integration guide](./frontend-integrations/seasonal-pricing.md) — package rules, quotes, and amendment pricing
- [Voucher integration guide](./frontend-integrations/vouchers.md) — voucher management, discount calculation, and booking/payment integration
- [Voucher remediation guide](./frontend-integrations/voucher-remediation.md) — public conflicts, payment-proof rejection, allocation evidence, staff state, and gross/discount revenue reporting
- [Housekeeping and inventory frontend integration guide](./frontend-integrations/housekeeping-inventory.md) — units, materials, task types, room standards, tasks, movements, and completion dispositions
- [Housekeeping and inventory end-to-end workflow](../workflows/housekeeping-inventory.md) — operational lifecycle, automatic/manual paths, edge cases, navigation, and affected database tables
- [Rental equipment integration guide](./frontend-integrations/rental-equipment.md) — rental-only catalog, required rates, and create-time inventory provisioning

- [Finished unified staff bookings guide](./frontend-integrations/archived/unified-bookings.md) —
  the unified reservation and customer-payment-review contract for the staff frontend
- [Finished customer checkout holds guide](./frontend-integrations/archived/checkout-holds.md) —
  the server-timed hold and manual payment-proof contract for the customer frontend
- [Finished staff advance booking guide](./frontend-integrations/archived/staff-checkout-holds.md) —
  the protected Admin hold, payment-proof completion and idempotency contract
- [Test accounts](./test-accounts.md) — development-only seeded accounts and
  records
- [Testing database reset](./guides/testing-database-reset.md) — repeatable scenario
  fixtures and preservation of existing Cloudinary gallery links
- [Public catalog cache](./guides/catalog-cache.md) — optional Redis configuration, freshness, maintenance and isolated verification
- [Guest transactional emails](./guides/transactional-emails.md) — shared HTML/text layout, event mapping, snapshot data and local previews
- [Local media](./guides/local-media.md) — persistent local images, protected expiring proof access, and provider configuration
- [Local email](./guides/local-email.md) — disabled offline delivery, unavailable OTP workflows, and local staff notifications
- [Development setup](./guides/development-setup.md) — clone all repositories and run online or offline development
- [Docker development quick guide](./guides/docker-development.md) — short Docker setup, migration, seed, and daily commands
- [Local Docker deployment](./guides/local-deployment.md) — one-device startup, persistent volumes, frontend origins, and recovery commands
- [Plan archives](./plans/archives/README.md) — completed milestones and
  historical plans

The current-plan page states when no plan is active. Frontend guides document
the current API contract. Archived documents are historical context and must
not override runtime behavior or current Swagger.

Current payment contract: [Payment methods and accounts](./frontend-integrations/payment-methods.md).
