# Test Accounts

These accounts are created by `npm run prisma:seed` for development and
frontend testing only. Never use this shared password in a production database.

All demo accounts use:

```text
Password: MuniMuni-Test-2026!
```

| Role       | Email                              | Intended testing                              |
| ---------- | ---------------------------------- | --------------------------------------------- |
| Superadmin | `superadmin@test.munimuni.local`   | All routes, permissions, audit, and settings  |
| Admin      | `admin@test.munimuni.local`        | Daily administration and resort settings     |
| Manager    | `manager@test.munimuni.local`      | Operations, packages, reservations, payments |
| Front Desk | `frontdesk@test.munimuni.local`    | Bookings, guests, assignments, and payments  |

The bootstrap Superadmin configured through `BOOTSTRAP_ADMIN_EMAIL` is also
created. Its password is the value of `BOOTSTRAP_ADMIN_PASSWORD`; it is required
to change that password on first login. The four demo accounts above do not
require an initial password change.

## Public booking test records

These do not require a customer account:

| Booking reference        | Contact email                    | Scenario                    |
| ------------------------ | -------------------------------- | --------------------------- |
| `MUNI-1000000000000001`  | `maria.santos@example.com`       | Pending Basic Day Tour      |
| `MUNI-1000000000000002`  | `jose.reyes@example.com`         | Pending cottage day tour    |
| `MUNI-1000000000000003`  | `ana.cruz@example.com`           | Confirmed overnight booking |

The seed also includes active and draft packages, amenities, accommodation
types and units, galleries, equipment profiles and assets, occupants, a
verified payment, a partial refund, pending/rejected payment proofs, audit
events, resort settings, and an expired revoked session.

Seeded gallery URLs and payment-proof metadata are test placeholders. Gallery
management and real proof-file retrieval should be tested by uploading files
through the API against the configured media provider.
