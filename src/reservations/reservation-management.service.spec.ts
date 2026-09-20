import { BadRequestException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationManagementService } from './reservation-management.service';
import { ReservationExpirationService } from './reservation-expiration.service';
import { ReservationConfirmationService } from './reservation-confirmation.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'MANAGER',
  permissions: ['reservations:read', 'reservations:update'],
  mustChangePassword: false,
};
const context = { ipAddress: '127.0.0.1', userAgent: 'test' };

const reservationRecord = (
  status: string,
  internalNotes: string | null = null,
) => ({
  id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
  bookingReference: 'MUNI-A1B2C3D4E5F60708',
  status,
  packageId: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
  packageName: 'Basic Day Tour',
  packageType: 'DAY_TOUR',
  pricingMode: 'PER_PERSON',
  startDate: new Date('2026-09-05T00:00:00.000Z'),
  endDate: new Date('2026-09-06T00:00:00.000Z'),
  guestCount: 4,
  contactFirstName: 'Maria',
  contactLastName: 'Santos',
  contactEmail: 'maria@example.com',
  contactPhone: '+63 917 123 4567',
  specialRequests: null,
  internalNotes,
  packageBasePrice: null,
  entrancePricePerGuest: new Prisma.Decimal('300.00'),
  includedGuests: null,
  chargedEntranceGuestCount: 4,
  packageSubtotal: new Prisma.Decimal('0.00'),
  entranceSubtotal: new Prisma.Decimal('1200.00'),
  extrasSubtotal: new Prisma.Decimal('0.00'),
  totalAmount: new Prisma.Decimal('1200.00'),
  checkInTime: '08:00',
  checkOutTime: '17:00',
  depositPercentage: 50,
  requiredDepositAmount: new Prisma.Decimal('600.00'),
  paymentDeadline: new Date('2026-08-26T08:00:00.000Z'),
  inclusions: [],
  extras: [],
  accommodationRequirements: [],
  payments: [],
  _count: { occupants: 2 },
  createdAt: new Date('2026-08-25T08:00:00.000Z'),
  updatedAt: new Date('2026-08-25T08:15:00.000Z'),
});

describe('ReservationManagementService', () => {
  const database = {
    reservationUnitOccupancy: { findMany: jest.fn().mockResolvedValue([]) },
    reservation: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    accommodationUnit: { findMany: jest.fn() },
    reservationUnitAssignment: {
      findFirst: jest.fn(),
      deleteMany: jest.fn(),
      createMany: jest.fn(),
      updateMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const expiration = { expireDue: jest.fn(), expireOne: jest.fn() };
  const confirmation = { evaluate: jest.fn() };
  const service = new ReservationManagementService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    expiration as unknown as ReservationExpirationService,
    confirmation as unknown as ReservationConfirmationService,
  );

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-08-28T12:00:00.000Z') });
    jest.clearAllMocks();
    confirmation.evaluate.mockResolvedValue({ state: 'CONFIRMED' });
    database.$transaction.mockImplementation((operation: unknown) => {
      if (typeof operation === 'function') {
        return Promise.resolve(
          (operation as (transaction: typeof database) => unknown)(database),
        );
      }
      return Promise.all(operation as Promise<unknown>[]);
    });
  });

  it('serializes paid-at-creation bookings without a payment deadline', async () => {
    database.reservation.findUnique.mockResolvedValue({
      ...reservationRecord('CONFIRMED'),
      paymentDeadline: null,
      depositPercentage: 100,
      requiredDepositAmount: new Prisma.Decimal('1200.00'),
      payments: [
        { amount: new Prisma.Decimal('1200.00'), voidedAt: null, refunds: [] },
      ],
    });
    expect(
      await service.findOne('ae453ebd-aec4-46bb-8329-b8d1b8b7fa80'),
    ).toMatchObject({
      status: 'CONFIRMED',
      deposit: {
        percentage: 100,
        requiredAmount: '1200.00',
        paymentDeadline: null,
        satisfied: true,
      },
      paymentSummary: { balanceDue: '0.00', state: 'PAID' },
    });
  });

  afterEach(() => jest.useRealTimers());

  it.each([
    ['2026-09-05T08:59:59.999Z', true, '16:59', 'lt', 'lte'],
    ['2026-09-05T09:00:00.000Z', true, '17:00', 'lt', 'lte'],
    ['2026-09-05T09:00:00.000Z', false, '17:00', 'gt', 'gt'],
    ['2026-09-05T16:00:00.000Z', true, '00:00', 'lt', 'lte'],
  ])(
    'filters active departures before pagination at %s (overdue=%s)',
    async (instant, overdue, clock, dateOperator, clockOperator) => {
      jest.setSystemTime(new Date(instant));
      database.reservation.findMany.mockResolvedValue([]);
      database.reservation.count.mockResolvedValue(25);
      const result = await service.findAll({
        overdue,
        search: 'Maria',
        page: 2,
        limit: 10,
      });
      const args = (
        database.reservation.findMany.mock.calls as unknown[][]
      )[0][0] as {
        where: Prisma.ReservationWhereInput;
      };
      const today = new Date(
        instant === '2026-09-05T16:00:00.000Z'
          ? '2026-09-06T00:00:00Z'
          : '2026-09-05T00:00:00Z',
      );
      expect(args).toMatchObject({
        skip: 10,
        take: 10,
        where: {
          status: 'CHECKED_IN',
          AND: {
            OR: [
              {
                packageType: 'OVERNIGHT',
                OR: [
                  { endDate: { [dateOperator]: today } },
                  { endDate: today, checkOutTime: { [clockOperator]: clock } },
                ],
              },
              {
                packageType: 'DAY_TOUR',
                OR: [
                  { startDate: { [dateOperator]: today } },
                  {
                    startDate: today,
                    checkOutTime: { [clockOperator]: clock },
                  },
                ],
              },
            ],
          },
        },
      });
      expect(args.where.OR).toBeDefined();
      expect(database.reservation.count).toHaveBeenCalledWith({
        where: args.where,
      });
      expect(result.pagination).toEqual({
        page: 2,
        limit: 10,
        total: 25,
        totalPages: 3,
      });
    },
  );

  it('lists reservations with filters and pagination', async () => {
    database.reservation.findMany.mockResolvedValue([
      reservationRecord('PENDING'),
    ]);
    database.reservation.count.mockResolvedValue(1);

    const result = await service.findAll({
      status: 'PENDING',
      type: 'DAY_TOUR',
      from: '2026-09-01',
      to: '2026-09-30',
      page: 1,
      limit: 20,
    });

    expect(result.pagination).toEqual({
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
    });
    expect(result.data[0]).toEqual(
      expect.objectContaining({
        id: reservationRecord('PENDING').id,
        occupantRegistration: {
          expectedCount: 4,
          registeredCount: 2,
          complete: false,
        },
        paymentSummary: {
          paidAmount: '0.00',
          refundedAmount: '0.00',
          netPaidAmount: '0.00',
          balanceDue: '1200.00',
          state: 'UNPAID',
        },
        deposit: {
          percentage: 50,
          requiredAmount: '600.00',
          paymentDeadline: '2026-08-26T08:00:00.000Z',
          satisfied: false,
        },
      }),
    );
  });

  it('includes a derived payment summary without transaction details', async () => {
    database.reservation.findUnique.mockResolvedValue({
      ...reservationRecord('CONFIRMED'),
      payments: [
        {
          amount: new Prisma.Decimal('800.00'),
          voidedAt: null,
          refunds: [{ amount: new Prisma.Decimal('100.00'), voidedAt: null }],
        },
      ],
    });

    const result = await service.findOne(reservationRecord('CONFIRMED').id);

    expect(result.paymentSummary).toEqual({
      paidAmount: '800.00',
      refundedAmount: '100.00',
      netPaidAmount: '700.00',
      balanceDue: '500.00',
      state: 'PARTIALLY_PAID',
    });
    expect(result).not.toHaveProperty('payments');
  });

  it('delegates confirmation so required units are assigned first', async () => {
    const paidReservation = {
      ...reservationRecord('PENDING'),
      payments: [
        {
          amount: new Prisma.Decimal('600.00'),
          voidedAt: null,
          refunds: [],
        },
      ],
    };
    database.reservation.findUnique
      .mockResolvedValueOnce(paidReservation)
      .mockResolvedValueOnce(reservationRecord('CONFIRMED'));

    const result = await service.updateStatus(
      actor,
      reservationRecord('PENDING').id,
      { status: 'CONFIRMED' },
      context,
    );

    expect(result.status).toBe('CONFIRMED');
    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    expect(confirmation.evaluate).toHaveBeenCalledWith(
      database,
      paidReservation.id,
      actor,
      context,
    );
  });

  it('rejects confirmation before the required deposit is verified', async () => {
    confirmation.evaluate.mockResolvedValue({ state: 'NOT_ELIGIBLE' });
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord('PENDING'),
    );

    await expect(
      service.updateStatus(
        actor,
        reservationRecord('PENDING').id,
        { status: 'CONFIRMED' },
        context,
      ),
    ).rejects.toThrow('required deposit');
    expect(database.reservation.update).not.toHaveBeenCalled();
  });

  it('extends a pending payment deadline and audits no reason contents', async () => {
    const after = {
      ...reservationRecord('PENDING'),
      paymentDeadline: new Date('2026-09-01T08:00:00.000Z'),
    };
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord('PENDING'),
    );
    database.reservation.update.mockResolvedValue(after);

    const result = await service.extendPaymentDeadline(
      actor,
      reservationRecord('PENDING').id,
      {
        paymentDeadline: '2026-09-01T08:00:00.000Z',
        reason: 'Customer requested additional transfer time',
      },
      context,
    );

    expect(result.deposit.paymentDeadline).toBe('2026-09-01T08:00:00.000Z');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reservation.payment_deadline_extended',
        details: {
          before: '2026-08-26T08:00:00.000Z',
          after: '2026-09-01T08:00:00.000Z',
          reasonProvided: true,
        },
      }),
      database,
    );
  });

  it('does not reopen a rejected reservation', async () => {
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord('REJECTED'),
    );

    await expect(
      service.updateStatus(
        actor,
        reservationRecord('REJECTED').id,
        { status: 'CONFIRMED' },
        context,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(database.reservation.update).not.toHaveBeenCalled();
  });

  it('audits a notes update without copying note contents', async () => {
    database.reservation.findUnique.mockResolvedValue(
      reservationRecord('PENDING'),
    );
    database.reservation.update.mockResolvedValue(
      reservationRecord('PENDING', 'Call before arrival.'),
    );

    await service.updateNotes(
      actor,
      reservationRecord('PENDING').id,
      { internalNotes: 'Call before arrival.' },
      context,
    );

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESERVATION_NOTES_UPDATED',
        details: { changed: true, cleared: false },
      }),
      database,
    );
  });

  it('replaces physical units that match an overnight requirement', async () => {
    const requirementId = '2a760a4f-cff0-4e12-8f3f-20398889ded4';
    const accommodationTypeId = 'ce56cc18-9272-490c-900a-c459db55fef5';
    const unitId = '7df3616b-17ce-453b-8754-405011f62f5e';
    const before = {
      ...reservationRecord('CONFIRMED'),
      packageType: 'OVERNIGHT',
      pricingMode: 'FIXED',
      accommodationRequirements: [
        {
          id: requirementId,
          accommodationTypeId,
          accommodationTypeName: 'Deluxe Room',
          maxGuestsPerUnit: 4,
          quantity: 1,
          unitAssignments: [],
        },
      ],
    };
    const after = {
      ...before,
      accommodationRequirements: [
        {
          ...before.accommodationRequirements[0],
          unitAssignments: [
            {
              id: 'c3babeb3-d581-471a-8700-34769df0f4ee',
              accommodationUnit: {
                id: unitId,
                code: 'ROOM-01',
                name: 'Deluxe Room 1',
              },
            },
          ],
        },
      ],
    };
    database.reservation.findUnique
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce(after);
    database.accommodationUnit.findMany.mockResolvedValue([
      {
        id: unitId,
        accommodationTypeId,
        code: 'ROOM-01',
        status: 'ACTIVE',
      },
    ]);
    database.reservationUnitAssignment.findFirst.mockResolvedValue(null);
    database.reservationUnitAssignment.deleteMany.mockResolvedValue({
      count: 0,
    });
    database.reservationUnitAssignment.createMany.mockResolvedValue({
      count: 1,
    });

    const result = await service.replaceAssignments(
      actor,
      before.id,
      { assignments: [{ accommodationTypeId, unitIds: [unitId] }] },
      context,
    );

    expect(result.unitAssignments).toEqual([
      {
        id: 'c3babeb3-d581-471a-8700-34769df0f4ee',
        accommodationType: {
          id: accommodationTypeId,
          name: 'Deluxe Room',
        },
        unit: {
          id: unitId,
          code: 'ROOM-01',
          name: 'Deluxe Room 1',
        },
      },
    ]);
    expect(database.reservationUnitAssignment.createMany).toHaveBeenCalledWith({
      data: [
        {
          reservationRequirementId: requirementId,
          accommodationUnitId: unitId,
          startDate: before.startDate,
          endDate: before.endDate,
          blocksAvailability: true,
        },
      ],
    });
  });

  it('does not leave a confirmed overnight reservation partly assigned', async () => {
    const before = {
      ...reservationRecord('CONFIRMED'),
      packageType: 'OVERNIGHT',
      accommodationRequirements: [
        {
          id: '2a760a4f-cff0-4e12-8f3f-20398889ded4',
          accommodationTypeId: 'ce56cc18-9272-490c-900a-c459db55fef5',
          accommodationTypeName: 'Deluxe Room',
          maxGuestsPerUnit: 4,
          quantity: 1,
          unitAssignments: [],
        },
      ],
    };
    database.reservation.findUnique.mockResolvedValue(before);

    await expect(
      service.replaceAssignments(
        actor,
        before.id,
        { assignments: [] },
        context,
      ),
    ).rejects.toThrow('keep every required unit assigned');
    expect(
      database.reservationUnitAssignment.deleteMany,
    ).not.toHaveBeenCalled();
  });
  it.each(['CHECKED_IN', 'CHECKED_OUT'])(
    'blocks generic cancellation of %s reservations',
    async (status) => {
      database.reservation.findUnique.mockResolvedValue({
        ...reservationRecord(status),
        checkedInAt: new Date('2026-09-05T00:00:00.000Z'),
      });
      await expect(
        service.updateStatus(
          actor,
          'reservation-id',
          { status: 'CANCELLED' },
          {},
        ),
      ).rejects.toThrow(`Reservation cannot move from ${status} to CANCELLED`);
      expect(database.reservation.update).not.toHaveBeenCalled();
    },
  );

  it('serializes actual lifecycle timestamps and staff actor links without deriving attendance from dates', async () => {
    database.reservation.findUnique.mockResolvedValue({
      ...reservationRecord('CHECKED_OUT'),
      checkedInAt: new Date('2026-09-05T00:15:00.000Z'),
      checkedOutAt: new Date('2026-09-05T08:45:00.000Z'),
      checkedInByUserId: actor.sub,
      checkedOutByUserId: actor.sub,
    });
    await expect(service.findOne('reservation-id')).resolves.toMatchObject({
      lifecycle: {
        checkedInAt: '2026-09-05T00:15:00.000Z',
        checkedOutAt: '2026-09-05T08:45:00.000Z',
        checkedInByUserId: actor.sub,
        checkedOutByUserId: actor.sub,
      },
    });
  });
  it.each(['CHECKED_IN', 'CHECKED_OUT'])(
    'freezes assignment replacement for %s stays',
    async (status) => {
      database.reservation.findUnique.mockResolvedValue(
        reservationRecord(status),
      );
      await expect(
        service.replaceAssignments(
          actor,
          'reservation-id',
          { assignments: [] },
          {},
        ),
      ).rejects.toThrow(
        'Units can only be assigned to pending or confirmed reservations',
      );
      expect(
        database.reservationUnitAssignment.deleteMany,
      ).not.toHaveBeenCalled();
      expect(
        database.reservationUnitAssignment.createMany,
      ).not.toHaveBeenCalled();
    },
  );
});
