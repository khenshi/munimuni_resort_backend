# Frontend Integration Guide

Use the current backend OpenAPI document for endpoint schemas and these guides
for workflow details:

- [Finished housekeeping inventory guide](./frontend-integrations/archived/housekeeping-inventory.md) — available/in-use balances, room and processing holdings, consumption, and returns
- [Finished rental equipment guide](./frontend-integrations/archived/rental-equipment.md)
- [Finished unified staff bookings guide](./frontend-integrations/archived/unified-bookings.md)
- [Finished customer checkout holds guide](./frontend-integrations/archived/checkout-holds.md)
- [Finished staff advance booking guide](./frontend-integrations/archived/staff-checkout-holds.md)
- [Local images and private proof access](./guides/local-media.md) — provider configuration, loopback HTTP image URLs, and unchanged expiring proof-link workflows
- [Local email behavior](./guides/local-email.md) — unavailable password-recovery and booking-management OTP workflows when email delivery is disabled
- [Local Docker deployment](./guides/local-deployment.md) — browser-visible origins and the internal staff proxy address

Archived plans describe historical behavior and do not override these contracts.

## Package price rules

Package catalog `basePrice` is the regular fallback and is always a decimal
string. Catalog responses do not calculate date-dependent prices. Use the
server quote and its totals for checkout; do not calculate payable amounts from
catalog prices.

Staff with `packages:read` can list `GET /api/v1/packages/:id/price-rules`.
Staff with `packages:update` can create a rule with `POST` or change one with
`PATCH /api/v1/packages/:id/price-rules/:ruleId`. Deactivate by patching
`status: INACTIVE` with a reason; reactivate with `status: ACTIVE`. Rules are
not deleted. An incompatible unit or malformed rule returns 400; an overlap
or conflicting reactivation returns 409.

Use `PER_GUEST` for per-person day tours, `PER_PACKAGE` for fixed day tours,
and `PER_NIGHT` for overnight packages. A `DATE_RANGE` has required start and
end dates and applies from the start up to, but excluding, the end. A `WEEKDAY`
uses `SUNDAY` through `SATURDAY` and optional effective start and end dates;
null bounds are open, so a rule without an end is permanent until deactivated.
For each charged date, a matching active date range takes precedence over a
weekday rule, then the regular price applies. Each rule belongs to one package.

Quotes and saved booking pricing include a `breakdown` with the charged date,
source package, rule or regular price, unit, two-decimal unit price, quantity,
and subtotal. Overnight stays can have different rates per night and exclude
checkout. Fixed day-tour extra guests use the active Basic Day Tour's resolved
per-guest rate. Booking extras remain separate. New holds save version-4 pricing
evidence and conversion copies it; older reservations can return a null
breakdown. Price and subtotal values remain decimal strings.
