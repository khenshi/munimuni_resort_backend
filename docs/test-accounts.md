# Test Accounts

These accounts are created by `npm run db:reset:testing` or
`npm run seed:accounts:demo` for development and frontend testing only.
The account-only command requires existing foundation roles and creates no
operational fixtures. Never use this shared password in a production database.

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
| Housekeeping | `housekeeping@test.munimuni.local` | Bookings, guests, assignments, and payments  |
| Suspended  | `suspended@test.munimuni.local`    | Suspended-account authentication handling    |
| Suspended  | `suspended-manager@test.munimuni.local` | Suspended manager authentication handling |

`npm run prisma:seed` creates foundation records and the bootstrap Superadmin
configured through `BOOTSTRAP_ADMIN_*`. It creates no demo accounts or bookings.
`npm run seed:foundation` creates permissions, roles, default grants, and default
resort settings only. `npm run seed:accounts:bootstrap` creates the configured
bootstrap account after foundation seeding. Its password remains environment
configured and must be changed on first login.

Account-only seeds preserve existing account passwords and profiles. They also
ensure the bootstrap/demo Superadmin has a linked administrative staff profile.
Foundation seeding preserves existing resort settings and additional role
grants. Demo account seeding requires `NODE_ENV=development` or
`NODE_ENV=test` and rejects production. Never use it on a deployed database
treated as production.

The complete reset links the housekeeping login to active staff profile
`TEST-2` and assigns housekeeping tasks to it; `TEST-1` links to front desk.
Account-only seeding creates only the administrative profile for the seeded
Superadmin; it does not create housekeeping profiles or task assignments.

## Public booking test records

These do not require a customer account:

| Booking reference       | Contact email               | Scenario                              |
| ----------------------- | --------------------------- | ------------------------------------- |
| `MUNI-1000000000000001` | `maria.santos@example.com`  | Confirmed day tour with balance due and pending proof |
| `MUNI-1000000000000002` | `jose.reyes@example.com`    | Confirmed overnight stay with extras  |
| `MUNI-1000000000000003` | `ana.cruz@example.com`      | Checked-in overnight stay             |
| `MUNI-1000000000000004` | `carlo.mendoza@example.com` | Checked-out overnight stay            |
| `MUNI-1000000000000005` | `liza.garcia@example.com`   | Confirmed day tour with rejected balance proof |
| `MUNI-1000000000000006` | `nico.ramos@example.com`    | Cancelled booking with refund history |
| `MUNI-1000000000000007` | `bea.flores@example.com`    | Cancelled past-date day tour          |
| `MUNI-1000000000000008` | `sara.lim@example.com`      | Checked-in overnight stay             |
| `MUNI-1000000000000009` | `anton.delacruz@example.com` | Checked-out overnight stay          |

## Booking payment request test records

| Payment request reference | Contact email              | Scenario                        |
| ------------------------- | -------------------------- | ------------------------------- |
| `PAYREQ-0000000000000001` | `jose.reyes@example.com`   | Approved and converted          |
| `PAYREQ-0000000000000002` | `paolo.torres@example.com` | Pending review with unit holds  |
| `PAYREQ-0000000000000003` | `bea.flores@example.com`   | Rejected price-mismatch proof |
| `PAYREQ-0000000000000004` | `liza.garcia@example.com`  | Rejected payment proof          |

The seed includes at least two readable examples for every supported status in
each status-bearing table or lifecycle field, plus active, draft, inactive,
maintenance, and suspended catalog or account examples where supported. It also
covers non-status enum values, booking extras and snapshots, unit holds and
occupancy, active and voided payments/refunds, price rules, booking-date blocks,
room-material inspections, issued and returned equipment rentals, audit events,
resort settings, and an expired revoked session.

The Rental Equipment catalog contains only priced rental types: Single Kayak,
Adult Life Vest, and the inactive Double Kayak awaiting stock. There is no
rentable toggle; inactive types retain their configured rates.
Equipment types have no category relation; the rental catalog is managed
directly through types, stock, and physical assets.

Seeded galleries reuse the public Cloudinary image URLs that were present
before the development database reset. Their provider ownership identifiers are
deliberately seed-only values, so removing a seeded gallery record cannot
delete the original Cloudinary asset. Payment-proof metadata remains a test
placeholder; test real proof-file retrieval by uploading through the API
against the configured media provider.

## Walk-in fixture scenarios

Updated development seeds add `MUNI-F100000000000001` through
`MUNI-F100000000000004`: cash day tour without email, online day tour with
screenshot metadata and corkage, reference-only online day tour with registered
occupants, and an assigned overnight cash booking without email. Each starts
on `DEMO_BASE_DATE`, or the current Manila date when it is omitted, and is fully
paid/confirmed. Reruns
preserve existing fixture records rather than moving dates or rewriting money.
Private evidence metadata is synthetic; no proof images are uploaded. Client
payment-request and balance-submission fixtures use the same evidence table.
Pending, rejected, and superseded records retain their proofs;
approved records link the same evidence to their payment. Fixture clones create
distinct evidence instead of copying evidence IDs or ownership links.

These updated fixture definitions were not run against the deployed resort-data
database during the shared-evidence migration. Only existing evidence was
backfilled there. Production-mode bootstrap skips demo fixtures.

The complete reset includes `TEST-TOWEL` (`REUSABLE`) with 16 available and 4
in use (2 in a room and 2 in laundry), `TEST-DETERGENT` (`CONSUMABLE`) with
4 available after consuming 6 and returning 4 from an issue of 10, and retired
zero-balance `TEST-SOAP`. Movement history covers transfer, consume, dispose,
return, receipt, and adjustments.
