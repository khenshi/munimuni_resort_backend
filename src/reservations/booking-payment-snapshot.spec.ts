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

  it('validates version 5 discount evidence and net totals', () => {
    const v5 = {
      ...snapshot,
      version: 5,
      pricing: {
        ...snapshot.pricing,
        voucher: null,
        discountAmount: '0.00',
        discountAllocations: [],
        totalAmount: '1200.00',
      },
    };
    expect(bookingPaymentSnapshotSchema.safeParse(v5).success).toBe(true);
    const discounted = {
      ...v5,
      pricing: {
        ...v5.pricing,
        voucher: {
          id: '4da3afc6-497f-4a84-97ee-76f9769e1cb7',
          code: 'STAY10',
          name: 'Ten percent',
          discountType: 'PERCENTAGE',
          value: '10.00',
          applicationBasis: 'SUBTOTAL',
          chargeScope: 'PACKAGE_ONLY',
          packageType: 'DAY_TOUR',
          packageIds: [],
          startsAt: null,
          endsAt: null,
        },
        discountAmount: '100.00',
        discountAllocations: [
          {
            date: null,
            eligibleAmount: '1200.00',
            discountAmount: '100.00',
          },
        ],
        totalAmount: '1100.00',
      },
    };
    expect(bookingPaymentSnapshotSchema.safeParse(discounted).success).toBe(
      true,
    );
    expect(
      bookingPaymentSnapshotSchema.safeParse({
        ...discounted,
        pricing: { ...discounted.pricing, totalAmount: '1200.00' },
      }).success,
    ).toBe(false);
  });
});
