import { Prisma } from '../generated/prisma/client';
import { seedWalkInFixtures } from '../../prisma/reset-testing';

describe('Development walk-in fixtures', () => {
  const db = {
    user: { findUniqueOrThrow: jest.fn() },
    resortSetting: { findUniqueOrThrow: jest.fn() },
    reservation: { findUnique: jest.fn(), create: jest.fn() },
    guestProfile: { upsert: jest.fn() },
    package: { findUniqueOrThrow: jest.fn() },
    bookingExtra: { findUniqueOrThrow: jest.fn() },
    accommodationUnit: { findMany: jest.fn() },
    reservationUnitAssignment: { createMany: jest.fn() },
    payment: { create: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const originalEnvironment = process.env.NODE_ENV;
  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-10-03T04:00:00Z'));
    process.env.NODE_ENV = 'test';
    db.user.findUniqueOrThrow.mockResolvedValue({ id: 'staff' });
    db.resortSetting.findUniqueOrThrow.mockResolvedValue({
      dayTourCheckInTime: '08:00',
      dayTourCheckOutTime: '17:00',
      overnightCheckInTime: '14:00',
      overnightCheckOutTime: '12:00',
    });
    db.reservation.findUnique.mockResolvedValue(null);
    db.guestProfile.upsert.mockResolvedValue({
      id: 'guest',
      firstName: 'Seed',
      lastName: 'Guest',
      phone: '+639171234567',
    });
    db.package.findUniqueOrThrow.mockImplementation(
      ({ where }: { where: { slug: string } }) => {
        const overnight = where.slug === 'family-overnight-escape';
        return Promise.resolve({
          id: 'package',
          name: 'Package',
          type: overnight ? 'OVERNIGHT' : 'DAY_TOUR',
          pricingMode: overnight ? 'FIXED' : 'PER_PERSON',
          weekdayPricePerGuest: new Prisma.Decimal(250),
          weekendPricePerGuest: new Prisma.Decimal(300),
          basePrice: new Prisma.Decimal(12500),
          includedGuests: null,
          inclusions: [],
          requirements: [],
        });
      },
    );
    db.bookingExtra.findUniqueOrThrow.mockResolvedValue({
      id: 'extra',
      name: 'Corkage',
      price: new Prisma.Decimal(500),
      pricingMode: 'PER_QUANTITY',
      effect: 'NONE',
      earlyCheckInTime: null,
    });
    db.reservation.create.mockResolvedValue({
      id: 'reservation',
      accommodationRequirements: [],
    });
    db.payment.create.mockResolvedValue({ id: 'payment' });
  });
  afterEach(() => {
    process.env.NODE_ENV = originalEnvironment;
    jest.useRealTimers();
  });

  it('covers both booking packages, full settlement, optional email and screenshot, and separate occupant readiness', async () => {
    await seedWalkInFixtures(db as unknown as Prisma.TransactionClient);
    const bookings = db.reservation.create.mock.calls as unknown as [
      {
        data: {
          bookingType: string;
          status: string;
          paymentOption: string;
          contactEmail: string | null;
          occupants: unknown;
          depositPercentage: number;
          startDate: Date;
        };
      },
    ][];
    expect(bookings).toHaveLength(4);
    for (const [args] of bookings) {
      expect(args.data).toMatchObject({
        bookingType: 'WALK_IN',
        status: 'CONFIRMED',
        paymentOption: 'FULL',
        depositPercentage: 100,
        startDate: new Date('2026-10-03'),
      });
    }
    expect(bookings[0][0].data.contactEmail).toBeNull();
    expect(bookings[2][0].data.occupants).toBeDefined();
    const payments = db.payment.create.mock.calls as unknown as [
      {
        data: {
          amount: Prisma.Decimal;
          method: string;
          externalReference: string | null;
          evidence: unknown;
        };
      },
    ][];
    expect(payments[0][0].data.method).toBe('CASH');
    expect(payments[0][0].data.externalReference).toBeNull();
    expect(payments[0][0].data.amount.toFixed(2)).toBe('600.00');
    expect(payments[1][0].data.evidence).toBeDefined();
    expect(payments[1][0].data.amount.toFixed(2)).toBe('1100.00');
    expect(payments[2][0].data.evidence).toBeUndefined();
    expect(payments[2][0].data.externalReference).toBeTruthy();
  });

  it('assigns only free active units for the overnight fixture', async () => {
    db.reservation.create
      .mockResolvedValueOnce({ id: 'day1', accommodationRequirements: [] })
      .mockResolvedValueOnce({ id: 'day2', accommodationRequirements: [] })
      .mockResolvedValueOnce({ id: 'day3', accommodationRequirements: [] })
      .mockResolvedValueOnce({
        id: 'overnight',
        accommodationRequirements: [
          { id: 'requirement', accommodationTypeId: 'rooms', quantity: 2 },
        ],
      });
    db.accommodationUnit.findMany.mockResolvedValue([
      { id: 'unit1' },
      { id: 'unit2' },
    ]);
    await seedWalkInFixtures(db as unknown as Prisma.TransactionClient);
    expect(db.accommodationUnit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'ACTIVE',
          activeOccupancy: null,
        }) as unknown,
      }),
    );
    expect(db.reservationUnitAssignment.createMany).toHaveBeenCalledWith({
      data: [
        {
          reservationRequirementId: 'requirement',
          accommodationUnitId: 'unit1',
          startDate: new Date('2026-10-03'),
          endDate: new Date('2026-10-04'),
          blocksAvailability: true,
        },
        {
          reservationRequirementId: 'requirement',
          accommodationUnitId: 'unit2',
          startDate: new Date('2026-10-03'),
          endDate: new Date('2026-10-04'),
          blocksAvailability: true,
        },
      ],
    });
  });

  it('preserves previously created fixture bookings and payments on reruns', async () => {
    db.reservation.findUnique.mockResolvedValue({ bookingType: 'WALK_IN' });
    await seedWalkInFixtures(db as unknown as Prisma.TransactionClient);
    expect(db.reservation.create).not.toHaveBeenCalled();
    expect(db.payment.create).not.toHaveBeenCalled();
    expect(db.guestProfile.upsert).not.toHaveBeenCalled();
  });

  it('rejects production mode before any database operation', async () => {
    process.env.NODE_ENV = 'production';
    await expect(
      seedWalkInFixtures(db as unknown as Prisma.TransactionClient),
    ).rejects.toThrow('development-only');
    expect(db.user.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});
