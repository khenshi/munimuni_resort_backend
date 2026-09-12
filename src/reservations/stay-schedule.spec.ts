import {
  stayTimeSchema,
  toStaySchedule,
  legacyStayTimes,
} from './stay-schedule';
import {
  bookingPaymentSnapshotSchema,
  snapshotStayTimes,
} from './booking-payment-snapshot';
import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from '../payments/booking-payment-requests.examples';

describe('Saved stay schedules', () => {
  it('uses the day-tour service date for both times, including UTC previous-day arrival', () => {
    expect(
      toStaySchedule('DAY_TOUR', '2026-10-01', '2026-10-02', {
        checkInTime: '07:00',
        checkOutTime: '17:00',
      }),
    ).toMatchObject({
      timezone: 'Asia/Manila',
      scheduledCheckInAt: '2026-09-30T23:00:00.000Z',
      scheduledCheckOutAt: '2026-10-01T09:00:00.000Z',
    });
  });
  it('uses overnight endDate for departure rather than the day after arrival', () => {
    expect(
      toStaySchedule(
        'OVERNIGHT',
        '2026-10-01',
        '2026-10-04',
        legacyStayTimes('OVERNIGHT'),
      ),
    ).toMatchObject({
      scheduledCheckInAt: '2026-10-01T06:00:00.000Z',
      scheduledCheckOutAt: '2026-10-04T04:00:00.000Z',
    });
  });
  it.each(['24:00', '8:00', '12:60', '12pm', ' 08:00', '08:00:00'])(
    'rejects malformed clock %s',
    (time) => {
      expect(stayTimeSchema.safeParse(time).success).toBe(false);
    },
  );
  const legacy = {
    version: 1,
    ...BOOKING_PAYMENT_REQUEST_EXAMPLE.booking,
    schedule: undefined,
    policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
  };
  it('reads version 1 using fixed defaults, without mutable settings', () => {
    expect(
      snapshotStayTimes(bookingPaymentSnapshotSchema.parse(legacy)),
    ).toEqual({ checkInTime: '08:00', checkOutTime: '17:00' });
  });
  it('retains custom version 2 clocks', () => {
    expect(
      snapshotStayTimes(
        bookingPaymentSnapshotSchema.parse({
          ...legacy,
          version: 2,
          schedule: { checkInTime: '09:00', checkOutTime: '18:00' },
        }),
      ),
    ).toEqual({ checkInTime: '09:00', checkOutTime: '18:00' });
  });
  it.each([undefined, { checkInTime: '17:00', checkOutTime: '08:00' }])(
    'rejects incomplete/inverted version 2 schedules',
    (schedule) => {
      expect(
        bookingPaymentSnapshotSchema.safeParse({
          ...legacy,
          version: 2,
          schedule,
        }).success,
      ).toBe(false);
    },
  );
});
