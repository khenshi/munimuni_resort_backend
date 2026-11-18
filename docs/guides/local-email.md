# Local email behavior

Docker email delivery is disabled by default. To connect the local stack to
Resend, add the following settings to the ignored `docker/local.env` file and
restart the Compose services:

```dotenv
EMAIL_PROVIDER=resend
NOTIFICATIONS_ENABLED=true
NOTIFICATION_EMAIL_ENABLED=true
NOTIFICATION_WORKER_ENABLED=true
PASSWORD_RECOVERY_ENABLED=true
RESEND_API_KEY=...
RESEND_FROM_EMAIL=verified-sender@example.com
PASSWORD_RECOVERY_SECRET=...
```

Set `EMAIL_PROVIDER=disabled` for a single-device installation without internet
email delivery. Keep these feature flags disabled as well:

```dotenv
EMAIL_PROVIDER=disabled
PASSWORD_RECOVERY_ENABLED=false
# Set true if authorized staff need local booking changes; customer email OTPs
# remain unavailable while EMAIL_PROVIDER=disabled.
BOOKING_CHANGES_ENABLED=false
NOTIFICATIONS_ENABLED=false
NOTIFICATION_EMAIL_ENABLED=false
NOTIFICATION_WORKER_ENABLED=false
```

The API rejects startup when disabled email is combined with password recovery
or notification email delivery. Booking changes only require their management
secret, so authorized staff workflows can remain available offline.

Ordinary staff email/password login remains available. Staff account changes and
password changes performed by an authorized logged-in user do not use email.
Password recovery and customer booking-management OTP routes return `503` with a
clear unavailable response. They do not query account or booking records before
the provider check and do not make a Resend request. `BOOKING_CHANGES_ENABLED`
may remain true when authorized staff need local amendments, cancellations, or
review operations; only the customer email-OTP path is unavailable.

In-app staff notifications remain available when `NOTIFICATIONS_ENABLED=true`.
With email delivery disabled, notification events and staff inbox records are
retained locally while guest and reviewer email deliveries are not queued. The
notification worker exits before reading its email outbox, so a disabled local
installation does not retry undeliverable messages.

For an online deployment, leave `EMAIL_PROVIDER` absent or set it to `resend` and
configure `RESEND_API_KEY` and `RESEND_FROM_EMAIL` for each enabled email feature.
The existing Resend delivery, idempotency, retry, and rate-limit behavior is
preserved. Never put the Resend API key in a frontend or container image.
