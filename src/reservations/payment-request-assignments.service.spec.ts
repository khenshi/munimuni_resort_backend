import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { BookingPaymentSnapshot } from './booking-payment-snapshot';
import { ReservationsService } from './reservations.service';

const requestId = '24fd28c6-cb3f-42f3-a5cc-40a565d139b2';
const typeId = 'ce56cc18-9272-490c-900a-c459db55fef5';
const oldUnitId = '7df3616b-17ce-453b-8754-405011f62f5e';
const newUnitId = '8ef148c7-3283-4d11-9f40-6c5e0ab1d3e7';

const snapshot = {
  version: 3,
  schedule: { checkInTime: '14:00', checkOutTime: '12:00' },
  package: {
    id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
    name: 'Family Overnight',
    type: 'OVERNIGHT',
    pricingMode: 'FIXED',
    basePrice: '1200.00',
    entrancePricePerGuest: null,
    includedGuests: null,
    inclusions: [],
    accommodationRequirements: [
      {
        accommodationTypeId: typeId,
        accommodationTypeName: 'Deluxe Room',
        maxGuestsPerUnit: 4,
        quantity: 1,
      },
    ],
  },
  stay: {
    startDate: '2026-10-01',
    endDate: '2026-10-03',
    guestCount: 2,
    numberOfNights: 2,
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
    chargedEntranceGuestCount: 0,
    packageSubtotal: '1200.00',
    entranceSubtotal: '0.00',
    extrasSubtotal: '0.00',
    totalAmount: '1200.00',
  },
  policy: {
    fullPaymentRequired: true,
    downpaymentPercentage: 50,
    dayTourDailyCapacity: 100,
  },
} as BookingPaymentSnapshot;

describe('ReservationsService payment request assignments', () => {
  const transaction = {
    $queryRaw: jest.fn(),
    accommodationUnit: { findMany: jest.fn() },
    reservationUnitAssignment: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
    reservationUnitOccupancy: { findMany: jest.fn() },
  };
  const service = Object.create(
    ReservationsService.prototype,
  ) as ReservationsService;

  beforeEach(() => {
    jest.clearAllMocks();
    transaction.reservationUnitAssignment.findMany.mockResolvedValue([
      {
        id: 'old-assignment',
        accommodationUnitId: oldUnitId,
        blocksAvailability: true,
      },
    ]);
    transaction.accommodationUnit.findMany.mockResolvedValue([
      {
        id: newUnitId,
        code: 'ROOM-02',
        accommodationTypeId: typeId,
        status: 'ACTIVE',
      },
    ]);
    transaction.reservationUnitAssignment.findFirst.mockResolvedValue(null);
    transaction.reservationUnitOccupancy.findMany.mockResolvedValue([]);
  });

  it('replaces a held unit while preserving the previous row as released history', async () => {
    const result = await service.replacePaymentRequestAssignments(
      transaction as unknown as Prisma.TransactionClient,
      requestId,
      snapshot,
      { assignments: [{ accommodationTypeId: typeId, unitIds: [newUnitId] }] },
    );

    expect(result).toEqual({
      beforeUnitIds: [oldUnitId],
      afterUnitIds: [newUnitId],
    });
    expect(
      transaction.reservationUnitAssignment.updateMany,
    ).toHaveBeenCalledWith({
      where: {
        bookingPaymentRequestId: requestId,
        accommodationUnitId: { in: [oldUnitId] },
        blocksAvailability: true,
      },
      data: { blocksAvailability: false },
    });
    expect(transaction.reservationUnitAssignment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        bookingPaymentRequestId: requestId,
        accommodationUnitId: newUnitId,
        blocksAvailability: true,
      }) as unknown,
    });
  });

  it('checks overlap before changing the original hold', async () => {
    transaction.reservationUnitAssignment.findFirst.mockResolvedValue({
      accommodationUnit: { code: 'ROOM-02' },
    });

    await expect(
      service.replacePaymentRequestAssignments(
        transaction as unknown as Prisma.TransactionClient,
        requestId,
        snapshot,
        {
          assignments: [{ accommodationTypeId: typeId, unitIds: [newUnitId] }],
        },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      transaction.reservationUnitAssignment.updateMany,
    ).not.toHaveBeenCalled();
    expect(transaction.reservationUnitAssignment.create).not.toHaveBeenCalled();
  });
});
