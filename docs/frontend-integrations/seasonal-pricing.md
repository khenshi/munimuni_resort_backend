# Seasonal Pricing Integration Guide

Use the current backend OpenAPI document for exact request and response
schemas. The backend is the pricing authority; the frontend must not calculate
payable amounts from catalog prices.

## Package price rules

Package catalog `basePrice` is the regular fallback and is always a decimal
string. Catalog responses do not calculate date-dependent prices. Use the
server quote and its totals for checkout.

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
per-guest rate. Booking extras remain separate. New holds save version-4
pricing evidence and conversion copies it; older reservations can return a
null breakdown. Price and subtotal values remain decimal strings.

## Amendment pricing

Use `POST /api/v1/public/booking-management/preview` for a customer preview.
Staff use `POST /api/v1/reservations/:id/change-preview`. Display the returned
pricing breakdown, total, and `balanceDue`; submit the change only after the
customer or staff member accepts the preview.

For an amendment to the same package:

- unchanged charged dates reuse their saved unit prices;
- removed dates disappear from the proposed breakdown;
- newly added charged dates resolve against the rules currently active for
  those dates; and
- changing to another package resolves all proposed dates using that package's
  current rules.

For overnight stays, each night is resolved independently in
`[startDate, endDate)`; the checkout date is not charged. A seasonal rate is
therefore removed only when its old charged date is removed or the new date no
longer matches the rule. Moving to another date inside the same active range
still receives the seasonal rate.

The existing reservation remains unchanged until the amendment is approved.
Later price-rule edits do not rewrite saved reservation or hold pricing.
