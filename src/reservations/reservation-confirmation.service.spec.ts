import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { ReservationConfirmationService } from './reservation-confirmation.service';

const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const requirementId = '18b05fdd-dd4b-4801-a961-6f42af18bf72';
const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['payments:create'],
  mustChangePassword: false,
};
const reservation = (overrides: Record<string, unknown> = {}) => ({
  id: reservationId,
  status: 'PENDING',
  packageType: 'OVERNIGHT',
  startDate: new Date('2026-09-10T00:00:00.000Z'),
  endDate: new Date('2026-09-11T00:00:00.000Z'),
  totalAmount: new Prisma.Decimal('1200.00'),
  requiredDepositAmount: new Prisma.Decimal('600.00'),
  payments: [
    {
      amount: new Prisma.Decimal('600.00'),
      voidedAt: null,
      refunds: [],
    },
  ],
  accommodationRequirements: [
    {
      id: requirementId,
      accommodationTypeId: 'b5596fd7-49a4-470f-89c2-34f791f1998d',
      accommodationTypeName: 'Deluxe Room',
      quantity: 1,
      unitAssignments: [],
    },
  ],
  ...overrides,
});

describe('ReservationConfirmationService', () => {
  const transaction = {
    reservationUnitOccupancy: { findMany: jest.fn().mockResolvedValue([]) },
    reservation: { findUnique: jest.fn(), update: jest.fn() },
    accommodationUnit: { findMany: jest.fn() },
    reservationUnitAssignment: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new ReservationConfirmationService(
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    transaction.reservation.findUnique.mockResolvedValue(reservation());
    transaction.accommodationUnit.findMany.mockResolvedValue([
      {
        id: 'b0c88b2c-4478-45a8-b504-f90f0969a5e1',
        code: 'ROOM-001',
        accommodationTypeId: 'b5596fd7-49a4-470f-89c2-34f791f1998d',
      },
    ]);
    transaction.reservationUnitAssignment.findMany.mockResolvedValue([]);
  });

  it('does not assign a candidate deactivated while waiting for its unit lock', async () => {
    transaction.accommodationUnit.findMany
      .mockResolvedValueOnce([
        {
          id: 'unit-1',
          code: 'ROOM-001',
          accommodationTypeId: 'b5596fd7-49a4-470f-89c2-34f791f1998d',
        },
      ])
      .mockResolvedValueOnce([]);
    await expect(
      service.evaluate(
        transaction as unknown as Prisma.TransactionClient,
        reservationId,
        actor,
        {},
      ),
    ).resolves.toMatchObject({ state: 'AWAITING_UNIT_ASSIGNMENT' });
    expect(
      transaction.reservationUnitAssignment.createMany,
    ).not.toHaveBeenCalled();
    expect(transaction.reservation.update).not.toHaveBeenCalled();
  });

  it('assigns the first available matching unit and confirms atomically', async () => {
    const result = await service.evaluate(
      transaction as unknown as Prisma.TransactionClient,
      reservationId,
      actor,
      { ipAddress: '127.0.0.1' },
    );

    expect(result).toEqual({ state: 'CONFIRMED' });
    const createCalls = transaction.reservationUnitAssignment.createMany.mock
      .calls as unknown as Array<
      [{ data: Array<{ accommodationUnitId: string }> }]
    >;
    expect(createCalls[0][0].data[0].accommodationUnitId).toBe(
      'b0c88b2c-4478-45a8-b504-f90f0969a5e1',
    );
    const updateCalls = transaction.reservation.update.mock
      .calls as unknown as Array<[{ data: { status: string } }]>;
    expect(updateCalls[0][0].data.status).toBe('CONFIRMED');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'reservation.auto_confirmed' }),
      transaction,
    );
  });

  it('confirms a funded day tour without querying accommodation units', async () => {
    transaction.reservation.findUnique.mockResolvedValue(
      reservation({ packageType: 'DAY_TOUR', accommodationRequirements: [] }),
    );

    const result = await service.evaluate(
      transaction as unknown as Prisma.TransactionClient,
      reservationId,
      actor,
      {},
    );

    expect(result).toEqual({ state: 'CONFIRMED' });
    expect(transaction.accommodationUnit.findMany).not.toHaveBeenCalled();
  });

  it('assigns a cottage before confirming a funded day tour package', async () => {
    transaction.reservation.findUnique.mockResolvedValue(
      reservation({ packageType: 'DAY_TOUR' }),
    );

    await expect(
      service.evaluate(
        transaction as unknown as Prisma.TransactionClient,
        reservationId,
        actor,
        {},
      ),
    ).resolves.toEqual({ state: 'CONFIRMED' });

    expect(transaction.accommodationUnit.findMany).toHaveBeenCalledTimes(2);
    expect(transaction.reservationUnitAssignment.createMany).toHaveBeenCalled();
  });

  it('preserves an existing valid manual assignment', async () => {
    const unitId = 'b0c88b2c-4478-45a8-b504-f90f0969a5e1';
    transaction.reservation.findUnique.mockResolvedValue(
      reservation({
        accommodationRequirements: [
          {
            ...reservation().accommodationRequirements[0],
            unitAssignments: [
              {
                id: '0b75fb61-bc70-4ef1-bfcb-5f7d18773a13',
                accommodationUnitId: unitId,
                accommodationUnit: {
                  accommodationTypeId: 'b5596fd7-49a4-470f-89c2-34f791f1998d',
                  status: 'ACTIVE',
                },
              },
            ],
          },
        ],
      }),
    );

    const result = await service.evaluate(
      transaction as unknown as Prisma.TransactionClient,
      reservationId,
      actor,
      {},
    );

    expect(result).toEqual({ state: 'CONFIRMED' });
    expect(
      transaction.reservationUnitAssignment.deleteMany,
    ).not.toHaveBeenCalled();
    expect(
      transaction.reservationUnitAssignment.createMany,
    ).not.toHaveBeenCalled();
  });

  it('keeps verified money and reports when no matching unit is available', async () => {
    transaction.accommodationUnit.findMany.mockResolvedValue([]);

    const result = await service.evaluate(
      transaction as unknown as Prisma.TransactionClient,
      reservationId,
      actor,
      {},
    );

    expect(result).toEqual({
      state: 'AWAITING_UNIT_ASSIGNMENT',
      accommodationTypeNames: ['Deluxe Room'],
    });
    expect(transaction.reservation.update).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reservation.auto_confirmation_blocked',
      }),
      transaction,
    );
  });

  it('does nothing until the verified deposit threshold is reached', async () => {
    transaction.reservation.findUnique.mockResolvedValue(
      reservation({ payments: [] }),
    );

    const result = await service.evaluate(
      transaction as unknown as Prisma.TransactionClient,
      reservationId,
      actor,
      {},
    );

    expect(result).toEqual({ state: 'NOT_ELIGIBLE' });
    expect(transaction.accommodationUnit.findMany).not.toHaveBeenCalled();
    expect(transaction.reservation.update).not.toHaveBeenCalled();
  });
});
