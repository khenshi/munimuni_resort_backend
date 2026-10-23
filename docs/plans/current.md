# Current Plan

No active implementation plan.

Local email previews embed the bundled logo to avoid remote-image access failures.
Delivered emails retain the public HTTPS logo URL, whose availability needs
separate verification before sending.

The completed guest transactional email implementation is recorded at
[2026-10-23-guest-transactional-emails.md](./archives/2026-10-23-guest-transactional-emails.md).
See the [email guide](../guides/transactional-emails.md) for local previews and
the outstanding browser/inbox-client verification limits.
Email-reference prefill is also implemented locally with the paired booking
frontend; deploy that frontend before the backend link change. No migration is required.
New confirmation emails snapshot the guest name/count, booked dates and saved
times, accommodation type/quantity (or package), recorded payment and balance
in their existing delivery body (V4). A compact visit guide links directions
and resort policies; changes/cancellations are directed to the resort team.
Approval and staff-checkout confirmation enqueue happens after the initial
payment is recorded, within the same transaction. No migration is required.
Confirmation dates/times omit the "(Philippine time)" suffix, and accommodation
rows omit assigned unit names/codes. Already queued snapshots remain unchanged.

The completed housekeeping material in-use and consumption work is archived at
[2026-10-18-housekeeping-material-in-use-tracking.md](./archives/2026-10-18-housekeeping-material-in-use-tracking.md).
