import { STAFF_RESERVATION_EXAMPLE } from './reservations.examples';
import type { StayReadinessResponseDto } from './dto/reservation-stays.dto';
export const STAY_READINESS_EXAMPLE: StayReadinessResponseDto = {
  reservationId: STAFF_RESERVATION_EXAMPLE.id,
  status: 'CONFIRMED',
  evaluatedAt: '2026-09-05T00:00:00.000Z',
  schedule: STAFF_RESERVATION_EXAMPLE.schedule,
  overdue: false,
  occupantRegistration: {
    expectedCount: 4,
    registeredCount: 4,
    complete: true,
  },
  paymentSummary: {
    paidAmount: '1200.00',
    refundedAmount: '0.00',
    netPaidAmount: '1200.00',
    balanceDue: '0.00',
    state: 'PAID',
  },
  checkIn: { eligible: true, blockers: [], warnings: [], rooms: [] },
  checkOut: { eligible: false, blockers: ['WRONG_STATUS'], rooms: [] },
};
export const CHECKED_IN_RESERVATION_EXAMPLE = {
  ...STAFF_RESERVATION_EXAMPLE,
  status: 'CHECKED_IN',
  deposit: { ...STAFF_RESERVATION_EXAMPLE.deposit, satisfied: true },
  updatedAt: '2026-09-05T00:00:00.000Z',
  occupantRegistration: STAY_READINESS_EXAMPLE.occupantRegistration,
  paymentSummary: STAY_READINESS_EXAMPLE.paymentSummary,
  lifecycle: {
    checkedInAt: '2026-09-05T00:00:00.000Z',
    checkedInByUserId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    checkedOutAt: null,
    checkedOutByUserId: null,
  },
};
export const CHECKED_OUT_RESERVATION_EXAMPLE = {
  ...CHECKED_IN_RESERVATION_EXAMPLE,
  status: 'CHECKED_OUT',
  updatedAt: '2026-09-05T09:00:00.000Z',
  lifecycle: {
    ...CHECKED_IN_RESERVATION_EXAMPLE.lifecycle,
    checkedOutAt: '2026-09-05T09:00:00.000Z',
    checkedOutByUserId: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  },
};
