# Equipment Rental Configuration: Frontend Transition

Part 1a exposes configuration only. No rental issuance/payment/return API exists.

GET/PATCH `/api/v1/settings` adds rentalOpeningTime and rentalCutoffTime in
HH:mm Philippine time (Asia/Manila), default 06:00 and 17:00. Existing settings
read/update permissions apply. Opening must be strictly before cutoff, including
partial updates validated against stored values. Show these as equipment rental
hours, separate from stay arrival/departure times.

Existing equipment type APIs add pricingMode PER_INTERVAL and nullable
rentalIntervalMinutes. To configure PHP 50 per 3 minutes, send:

```json
{
  "isRentable": true,
  "rentalPrice": "50.00",
  "pricingMode": "PER_INTERVAL",
  "rentalIntervalMinutes": 3
}
```

Minutes must be whole numbers from 1 to 1440. Equipment management permissions
remain unchanged. Partial rate edits are supported; switching away from
PER_INTERVAL clears the saved interval, and non-interval requests must not send
non-null minutes. PER_HOUR remains a price per hour; PER_USE remains per use,
and PER_DAY is intended for the same-day rental window in the upcoming workflow.
For these existing modes rentalIntervalMinutes is null. Money responses remain
strings. Existing clients must accept the new enum value and response field.

Apply the migration only in the authorized rollout environment before
running the changed backend. This increment does not promise live rental
availability, collect rental payments, or enforce a checkout blocker.
