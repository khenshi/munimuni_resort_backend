# Important Decisions

| Decision | Reason | Consequence / trade-off |
| --- | --- | --- |
| Feature-based NestJS modules with thin controllers and service-owned rules | Keeps business areas readable and independently extensible | Cross-feature workflows require explicit service/module coordination |
| Zod DTOs are the runtime, TypeScript, and Swagger contract source | Prevents validation/documentation drift | Do not introduce decorator-based validation libraries |
| Neon PostgreSQL through Prisma; pooled runtime URL and direct migration URL | Fits serverless deployment while keeping reliable schema operations | Deployment must configure two URLs when it runs migrations |
| Short access JWT plus rotating, hashed, database-backed refresh sessions | Keeps API authorization stateless while supporting logout, device revocation, and expiry | Refresh requests require cookies, trusted origins, and session storage |
| Database-backed roles and permission catalog | Staff access can evolve without code-defined role checks | Permission keys remain code/seed-defined; Superadmin is protected |
| Customers book without accounts; later access uses reference plus email | Reduces booking friction | Public lookup/update routes require throttling and minimal responses |
| Reservation catalog prices, requirements, and deposit policy are snapshotted | Historical totals remain stable when catalog/settings change | Existing reservations are not automatically repriced |
| Quotes are non-binding; creation rechecks under transaction locks | Allows live estimates without temporary inventory complexity | A quote can become unavailable before submission |
| New checkout details and full-payment proof are submitted together; accepted requests hold inventory during review | Avoids unpaid reservation records while supporting manual payment verification | Submission rechecks current price and capacity; conflicts retain evidence without promising a slot. Approval creates a fully paid booking transactionally; unpaid creation routes return 410, and staff use the same proof-review flow |
| Review-held and booked units share the existing assignment exclusion constraint | Protects physical inventory across both owner kinds at the database boundary | Assignment rows have exactly one reservation-requirement or payment-request owner; hold conversion must be atomic |
| Approval honours saved booking prices and transfers held units in place | Catalog edits must not rewrite payment evidence or reopen inventory during conversion | Invalid/inactive held units block approval; reconciliation requests cannot directly become bookings |
| Fully paid bookings created by proof approval have a null payment deadline | A paid-at-creation booking has no unpaid payment window | Existing deadline fields in reservation/proof responses become nullable; legacy pending bookings still require real deadlines |
| PostgreSQL constraints plus advisory locks protect capacity and assignments | Database remains the final concurrency authority | Neon adapter lock queries must return a serializable value (`::text AS lock`) |
| Cloudinary stores image bytes; relational owner tables store metadata | Efficient delivery without database blobs and with real ownership constraints | Provider credentials and cleanup failures require careful handling |
| Equipment supports `QUANTITY` and `INDIVIDUAL` tracking | Bulk items and uniquely identifiable assets need different stock behavior | Individual assets are managed separately and inherit type-level images |
| Operational settings live in a singleton database record | Authorized staff can change capacity and operating clocks without deployment | Legacy deposit/window setting columns remain stored but unexposed and unused; historical reservation snapshots are preserved |
| Operating times are saved at combined submission and retained at approval | Admin edits must not move an existing booking schedule | Overnight defaults 14:00/12:00, day tour 08:00/17:00, Asia/Manila; historical bookings/version 1 requests use fixed rollout defaults. Check-in limits will be enforced by lifecycle actions |
