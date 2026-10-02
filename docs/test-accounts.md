# Test Accounts

These accounts are created by `npm run prisma:seed` or `npm run db:reset:testing` for development and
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
| Housekeeping | `housekeeping@test.munimuni.local` | View, start/complete tasks, and issue/return materials |
| Suspended  | `suspended@test.munimuni.local`    | Suspended-account authentication handling    |

With the ordinary seed, the bootstrap Superadmin configured through `BOOTSTRAP_ADMIN_EMAIL` is also
created. Its password is the value of `BOOTSTRAP_ADMIN_PASSWORD`; it is required
to change that password on first login. The active demo accounts above do not
require an initial password change.

The testing reset links the housekeeping login to active staff profile
`TEST-2` in the housekeeping-enabled department and assigns housekeeping
fixtures to that profile. `TEST-1` remains linked to the front desk login.
Running the ordinary seed on an already seeded database adds a missing
housekeeping login without replacing existing demo data or passwords; only
the testing reset creates these staff links and task assignments.

## Public booking test records

These do not require a customer account:

| Booking reference       | Contact email               | Scenario                              |
| ----------------------- | --------------------------- | ------------------------------------- |
| `MUNI-1000000000000001` | `maria.santos@example.com`  | Pending Basic Day Tour                |
| `MUNI-1000000000000002` | `jose.reyes@example.com`    | Confirmed overnight stay with extras  |
| `MUNI-1000000000000003` | `ana.cruz@example.com`      | Checked-in overnight stay             |
| `MUNI-1000000000000004` | `carlo.mendoza@example.com` | Checked-out overnight stay            |
| `MUNI-1000000000000005` | `liza.garcia@example.com`   | Rejected booking                      |
| `MUNI-1000000000000006` | `nico.ramos@example.com`    | Cancelled booking with refund history |
| `MUNI-1000000000000007` | `bea.flores@example.com`    | Expired booking                       |

## Booking payment request test records

| Payment request reference | Contact email              | Scenario                        |
| ------------------------- | -------------------------- | ------------------------------- |
| `PAYREQ-0000000000000001` | `jose.reyes@example.com`   | Approved and converted          |
| `PAYREQ-0000000000000002` | `paolo.torres@example.com` | Pending review with unit holds  |
| `PAYREQ-0000000000000003` | `bea.flores@example.com`   | Requires price reconciliation   |
| `PAYREQ-0000000000000004` | `liza.garcia@example.com`  | Rejected payment proof          |

The seed includes active, draft, inactive, maintenance, and suspended catalog
or account examples where supported. It also covers every reservation, booking
payment request, and legacy payment-proof status; booking extras and snapshots;
unit holds and occupancy; active and voided payments/refunds; issued and
returned equipment rentals; audit events; resort settings; and an expired
revoked session.

Seeded galleries reuse the public Cloudinary image URLs that were present
before the development database reset. Their provider ownership identifiers are
deliberately seed-only values, so removing a seeded gallery record cannot
delete the original Cloudinary asset. Payment-proof metadata remains a test
placeholder; test real proof-file retrieval by uploading through the API
against the configured media provider.
