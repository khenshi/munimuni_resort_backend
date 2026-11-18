import { Prisma } from '../generated/prisma/client';
import { BookingExtrasService } from './booking-extras.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
} as never;
const context = { ipAddress: '127.0.0.1', userAgent: 'test' };

describe('BookingExtrasService', () => {
  const create = jest.fn<
    Promise<unknown>,
    [{ data: { slug: string }; select: unknown }]
  >();
  const database = {
    bookingExtra: {
      create,
      findMany: jest.fn(),
    },
    resortSetting: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const cache = {
    afterCommit: async (_families: unknown, work: () => Promise<unknown>) =>
      work(),
  };
  const service = new BookingExtrasService(
    database as never,
    audit as never,
    cache as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.$transaction.mockImplementation(
      async (operation: (transaction: typeof database) => Promise<unknown>) =>
        operation(database),
    );
  });

  it('derives a URL-safe slug from the name when creating an extra', async () => {
    database.bookingExtra.findMany.mockResolvedValue([]);
    database.bookingExtra.create.mockResolvedValue({
      id: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
      name: 'Early Check-in',
      slug: 'early-check-in',
      description: null,
      status: 'INACTIVE',
      applicablePackageTypes: [{ packageType: 'OVERNIGHT' }],
      pricingMode: 'FLAT',
      price: new Prisma.Decimal('500.00'),
      maxQuantity: null,
      effect: 'NONE',
      earlyCheckInTime: null,
      createdAt: new Date('2026-11-07T00:00:00.000Z'),
      updatedAt: new Date('2026-11-07T00:00:00.000Z'),
    });

    await service.create(
      actor,
      {
        name: 'Early Check-in',
        applicablePackageTypes: ['OVERNIGHT'],
        pricingMode: 'FLAT',
        price: '500.00',
      },
      context,
    );

    const createCall = create.mock.calls[0]?.[0];
    expect(createCall.data.slug).toBe('early-check-in');
  });

  it('adds a suffix when the normalized slug is already used', async () => {
    database.bookingExtra.findMany.mockResolvedValue([
      { slug: 'early-check-in' },
      { slug: 'early-check-in-2' },
    ]);
    database.bookingExtra.create.mockResolvedValue({
      id: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
      name: 'Early Check-in!',
      slug: 'early-check-in-3',
      description: null,
      status: 'INACTIVE',
      applicablePackageTypes: [{ packageType: 'OVERNIGHT' }],
      pricingMode: 'FLAT',
      price: new Prisma.Decimal('500.00'),
      maxQuantity: null,
      effect: 'NONE',
      earlyCheckInTime: null,
      createdAt: new Date('2026-11-07T00:00:00.000Z'),
      updatedAt: new Date('2026-11-07T00:00:00.000Z'),
    });

    await service.create(
      actor,
      {
        name: 'Early Check-in!',
        applicablePackageTypes: ['OVERNIGHT'],
        pricingMode: 'FLAT',
        price: '500.00',
      },
      context,
    );

    const createCall = create.mock.calls[0]?.[0];
    expect(createCall.data.slug).toBe('early-check-in-3');
  });

  it('allows an early arrival after the checkout clock when it precedes check-in', async () => {
    database.bookingExtra.findMany.mockResolvedValue([]);
    database.resortSetting.findUniqueOrThrow.mockResolvedValue({
      overnightCheckInTime: '14:00',
      overnightCheckOutTime: '12:00',
    });
    database.bookingExtra.create.mockResolvedValue({
      id: 'b9271c63-36dc-4c1e-adc6-27d58b019ba8',
      name: 'Early Check-in',
      slug: 'early-check-in',
      description: null,
      status: 'INACTIVE',
      applicablePackageTypes: [{ packageType: 'OVERNIGHT' }],
      pricingMode: 'FLAT',
      price: new Prisma.Decimal('500.00'),
      maxQuantity: null,
      effect: 'EARLY_CHECK_IN',
      earlyCheckInTime: '13:00',
      createdAt: new Date('2026-11-07T00:00:00.000Z'),
      updatedAt: new Date('2026-11-07T00:00:00.000Z'),
    });

    await service.create(
      actor,
      {
        name: 'Early Check-in',
        applicablePackageTypes: ['OVERNIGHT'],
        pricingMode: 'FLAT',
        price: '500.00',
        effect: 'EARLY_CHECK_IN',
        earlyCheckInTime: '13:00',
      },
      context,
    );

    expect(database.bookingExtra.create).toHaveBeenCalled();
  });
});
