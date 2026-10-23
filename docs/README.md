# Project Documentation

Start with the repository-wide [agent instructions](../AGENTS.md) and the
[current plan](./plans/current.md).

- [Frontend integration guide](./frontend-integration-guide.md) — current frontend contract guides
- [Housekeeping inventory](./frontend-integrations/housekeeping-inventory.md) — available/in-use balances, room and processing holdings, consumption, and returns
- [Rental equipment guide](./frontend-integrations/rental-equipment.md) — rental-only catalog, required rates, and Admin migration checklist

- [Unified staff bookings guide](./frontend-integrations/unified-bookings.md) —
  the unified reservation and customer-payment-review contract for the staff frontend
- [Customer checkout holds guide](./frontend-integrations/checkout-holds.md) —
  the server-timed hold and manual payment-proof contract for the customer frontend
- [Staff advance booking guide](./frontend-integrations/staff-checkout-holds.md) —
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
- [Local Docker deployment](./guides/local-deployment.md) — one-device startup, persistent volumes, frontend origins, and recovery commands
- [Plan archives](./plans/archives/README.md) — completed milestones and
  historical plans

The current-plan page states when no plan is active. Frontend guides document
the current API contract. Archived documents are historical context and must
not override runtime behavior or current Swagger.
