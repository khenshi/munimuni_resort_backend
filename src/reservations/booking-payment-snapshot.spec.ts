import { BOOKING_PAYMENT_REQUEST_EXAMPLE } from '../payments/booking-payment-requests.examples';
import { bookingPaymentSnapshotSchema } from './booking-payment-snapshot';

describe('booking payment snapshots', () => {
  const booking = BOOKING_PAYMENT_REQUEST_EXAMPLE.booking;
  const entry = {
    date: booking.stay.startDate,
    sourcePackageId: booking.package.id,
    sourcePackageName: booking.package.name,
    ruleId: null,
    ruleKind: 'BASE',
    rateName: 'Regular price',
    unit: 'PER_GUEST',
    unitPrice: '600.00',
    quantity: 2,
    subtotal: '1200.00',
  };
  const snapshot = {
    version: 4,
    ...booking,
    schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
    policy: { fullPaymentRequired: true, dayTourDailyCapacity: 100 },
    pricing: { ...booking.pricing, breakdown: [entry] },
  };
  it('requires version 4 breakdowns and validates their totals', () => {
    expect(bookingPaymentSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(
      bookingPaymentSnapshotSchema.safeParse({
        ...snapshot,
        pricing: { ...snapshot.pricing, breakdown: [] },
      }).success,
    ).toBe(false);
    expect(
      bookingPaymentSnapshotSchema.safeParse({
        ...snapshot,
        pricing: {
          ...snapshot.pricing,
          breakdown: [{ ...entry, subtotal: '1199.00' }],
        },
      }).success,
    ).toBe(false);
    expect(
      bookingPaymentSnapshotSchema.safeParse({
        ...snapshot,
        pricing: {
          ...snapshot.pricing,
          breakdown: [{ ...entry, unitPrice: 'invalid' }],
        },
      }).success,
    ).toBe(false);
    expect(
      bookingPaymentSnapshotSchema.safeParse({
        ...snapshot,
        pricing: {
          ...snapshot.pricing,
          breakdown: [{ ...entry, quantity: 1.5 }],
        },
      }).success,
    ).toBe(false);
  });
  it.each([1, 2, 3])(
    'keeps version %i readable without a breakdown',
    (version) => {
      expect(
        bookingPaymentSnapshotSchema.safeParse({
          ...snapshot,
          version,
          pricing: booking.pricing,
        }).success,
      ).toBe(true);
    },
  );
});
