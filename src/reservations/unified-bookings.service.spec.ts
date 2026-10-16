import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UnifiedBookingsService } from './unified-bookings.service';

const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const requestId = '24fd28c6-cb3f-42f3-a5cc-40a565d139b2';
const packageId = 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38';
const typeId = 'ce56cc18-9272-490c-900a-c459db55fef5';
const unitId = '7df3616b-17ce-453b-8754-405011f62f5e';

const snapshot = {
  version: 3,
  schedule: { checkInTime: '08:00', checkOutTime: '17:00' },
  package: {
    id: packageId,
    name: 'Basic Day Tour',
    type: 'DAY_TOUR',
    pricingMode: 'PER_PERSON',
    basePrice: null,
    entrancePricePerGuest: '600.00',
    includedGuests: null,
    inclusions: [],
    accommodationRequirements: [],
  },
  stay: {
    startDate: '2026-10-01',
    endDate: '2026-10-02',
    guestCount: 2,
    numberOfNights: 0,
  },
  contact: {
    firstName: 'Maria',
    lastName: 'Santos',
    email: 'maria@example.com',
    phone: '+639171234567',
  },
  specialRequests: null,
  extras: [],
  pricing: {
    chargedEntranceGuestCount: 2,
    packageSubtotal: '0.00',
    entranceSubtotal: '1200.00',
    extrasSubtotal: '0.00',
    totalAmount: '1200.00',
  },
  policy: {
    fullPaymentRequired: true,
    downpaymentPercentage: 50,
    dayTourDailyCapacity: 100,
  },
};

describe('UnifiedBookingsService', () => {
  const database = {
    reservation: { findMany: jest.fn(), count: jest.fn() },
    bookingPaymentRequest: { findMany: jest.fn(), count: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new UnifiedBookingsService(
    database as unknown as PrismaService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    database.reservation.findMany.mockResolvedValue([]);
    database.reservation.count.mockResolvedValue(0);
    database.bookingPaymentRequest.findMany.mockResolvedValue([]);
    database.bookingPaymentRequest.count.mockResolvedValue(0);
  });

  it('merges pending requests with reservations and keeps submitted money unverified', async () => {
    database.reservation.findMany.mockResolvedValue([
      {
        id: reservationId,
        bookingReference: 'MUNI-A1B2C3D4E5F60708',
        status: 'CONFIRMED',
        packageId,
        packageName: 'Confirmed Stay',
        packageType: 'OVERNIGHT',
        pricingMode: 'FIXED',
        startDate: new Date('2026-10-04T00:00:00.000Z'),
        endDate: new Date('2026-10-05T00:00:00.000Z'),
        guestCount: 2,
        contactFirstName: 'Jose',
        contactLastName: 'Reyes',
        contactEmail: 'jose@example.com',
        contactPhone: '+639172222222',
        paymentOption: 'FULL',
        requiredDepositAmount: new Prisma.Decimal('1200.00'),
        totalAmount: new Prisma.Decimal('1200.00'),
        payments: [
          {
            amount: new Prisma.Decimal('1200.00'),
            voidedAt: null,
            refunds: [],
          },
        ],
        accommodationRequirements: [],
        createdAt: new Date('2026-10-03T08:00:00.000Z'),
      },
    ]);
    database.reservation.count.mockResolvedValue(1);
    database.bookingPaymentRequest.findMany.mockResolvedValue([
      {
        id: requestId,
        reference: 'PAYREQ-A1B2C3D4E5F60708',
        status: 'PENDING_REVIEW',
        packageId,
        packageType: 'DAY_TOUR',
        startDate: new Date('2026-10-01T00:00:00.000Z'),
        endDate: new Date('2026-10-02T00:00:00.000Z'),
        guestCount: 2,
        contactEmail: 'maria@example.com',
        bookingSnapshot: snapshot,
        totalAmount: new Prisma.Decimal('1200.00'),
        paymentOption: 'FULL',
        requiredInitialAmount: new Prisma.Decimal('1200.00'),
        amount: new Prisma.Decimal('1200.00'),
        submittedAt: new Date('2026-10-03T09:00:00.000Z'),
        reservationId: null,
        unitHolds: [
          {
            accommodationUnit: {
              id: unitId,
              code: 'ROOM-01',
              name: 'Room 1',
              accommodationTypeId: typeId,
            },
          },
        ],
      },
    ]);
    database.bookingPaymentRequest.count.mockResolvedValue(1);

    const result = await service.findAll({ page: 1, limit: 20, source: 'ALL' });

    expect(result.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 2,
      totalPages: 1,
    });
    expect(result.data.map((item) => item.source)).toEqual([
      'BOOKING_PAYMENT_REQUEST',
      'RESERVATION',
    ]);
    expect(result.data[0]).toMatchObject({
      key: `booking-payment-request:${requestId}`,
      status: 'PENDING',
      verificationState: 'PENDING_REVIEW',
      submittedAmount: '1200.00',
      paymentSummary: null,
      inventoryHeld: true,
      units: [{ id: unitId }],
    });
    expect(result.data[1]).toMatchObject({
      key: `reservation:${reservationId}`,
      status: 'CONFIRMED',
      verificationState: 'VERIFIED',
      submittedAmount: null,
      paymentSummary: { state: 'PAID', balanceDue: '0.00' },
    });
    expect(result.data[0]).not.toHaveProperty('proof');
    expect(database.bookingPaymentRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ reservationId: null }) as unknown,
      }),
    );
  });

  it('routes a pending status filter only to unapproved requests', async () => {
    await service.findAll({
      page: 1,
      limit: 10,
      source: 'ALL',
      status: 'PENDING',
    });

    expect(database.reservation.findMany).not.toHaveBeenCalled();
    expect(database.reservation.count).not.toHaveBeenCalled();
    expect(database.bookingPaymentRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PENDING_REVIEW',
          reservationId: null,
        }) as unknown,
      }),
    );
  });
});
