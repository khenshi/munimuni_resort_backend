# Stay workflow frontend transition

Part 3 implements reservation-level attendance for overnight stays and day tours.
All routes are under `/api/v1`; update frontends together with the backend rollout.

## Staff flow

1. Use existing GET `/reservations` pagination/date/type filters for arrival and
   departure queues. `status=CHECKED_IN` gives the paginated active-stay list.
   A paginated overdue filter is next; readiness already provides overdue status.
2. GET `/reservations/:id/stay-readiness` requires `reservations:read`. Show
   saved scheduled times, guest registration/payment summaries and blocker codes.
   Readiness is advisory; actions rerun checks transactionally.
3. POST `/reservations/:id/check-in` requires `reservations:check-in`. Submit no
   body or `{}`. Do not send client dates, amounts or timestamps. It requires a
   confirmed fully settled booking, complete guests, valid assigned/free physical
   units and the saved time/date window. It does not allocate rooms or confirm an
   unpaid booking. Resolve blockers using separately authorized existing APIs.
4. POST `/reservations/:id/check-out` requires `reservations:check-out`, also with
   no body or `{}`. Complete guests and zero verified balance are required. Early
   and overdue departure work without repricing. Departure clears current unit
   ownership; original scheduled inventory remains blocked through booked dates.
5. Both return 200 with staff reservation lifecycle timestamps/actor IDs. Repeated
   identical actions preserve original attendance/audit; arrival after departure
   is invalid. After response failure, refresh details or retry the same action.

409 returns the standard envelope plus `blockers`. Codes: WRONG_STATUS,
OUTSIDE_BOOKED_DATES, BEFORE_CHECK_IN_TIME, CHECK_IN_WINDOW_ENDED,
INCOMPLETE_OCCUPANTS, PAYMENT_DUE, INVALID_ASSIGNMENTS, UNIT_OCCUPIED.
Show actionable messages without exposing another booking's occupant information.

## Guests, rooms and payments

Complete guests are required before arrival and throughout the stay. Authorized
staff may correct an active list only while maintaining the exact booked count.
Public list replacement stops at arrival; terminal bookings reject replacement.
Rooms cannot be replaced during a stay. Action permission does not grant
`guests:update` or ledger authority. On-site verified payments use the existing
staff payment API and `payments:create`. Public proof eligibility remains
pre-arrival; refunds/voids keep separate existing authority and audit behavior.
A financial correction can make an active balance due without undoing attendance;
settle it before departure. Corrections after departure do not undo departure.

Public lookup exposes lifecycle timestamps/status, with no actor IDs or internal
readiness. Times are server-recorded ISO UTC; display using Asia/Manila. A day-tour
arrival must be on its service date; overnight arrival must precede booked endDate.
Both enforce at/after scheduled arrival and strictly before scheduled departure.

## Release boundary

Apply all prior ordered migrations before running this release; none have been
applied by these changes. Part 3 has no new migration. Deploy a coordinated backend
cutover: old guest/payment/proof writers used separate reservation lock keys and
must not run alongside lifecycle writers. Verify actual PostgreSQL occupancy
uniqueness, shared locking, rollback and concurrent financial/guest/stay changes
in a nonproduction environment; repository tests mock persistence.

Overdue physical units remain unavailable even beyond scheduled ranges until
staff records departure. Current availability conservatively blocks those units
for future requests; quotes do not hold inventory or predict actual departure.
No automatic checkout, late fee, no-show, housekeeping, room move, extension or
attendance correction route is introduced.
