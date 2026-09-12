import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationExpirationService } from './reservation-expiration.service';

const overdueReservation = (overrides: Record<string, unknown> = {}) => ({
  id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
  status: 'PENDING',
  paymentDeadline: new Date('2026-08-27T08:00:00.000Z'),
  requiredDepositAmount: new Prisma.Decimal('600.00'),
  totalAmount: new Prisma.Decimal('1200.00'),
  payments: [],
  paymentSubmissions: [],
  ...overrides,
});

describe('ReservationExpirationService', () => {
  const database = {
    reservation: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    reservationUnitAssignment: { updateMany: jest.fn() },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new ReservationExpirationService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
  });

  it('expires an overdue under-deposited reservation and releases units', async () => {
    database.reservation.findUnique.mockResolvedValue(overdueReservation());

    await expect(service.expireOne(overdueReservation().id)).resolves.toBe(
      true,
    );

    expect(database.reservation.update).toHaveBeenCalledTimes(1);
    expect(database.reservationUnitAssignment.updateMany).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'reservation.expired' }),
      database,
    );
  });

  it.each([
    {
      name: 'a paid-at-creation booking with no deadline',
      overrides: { status: 'CONFIRMED', paymentDeadline: null },
    },
    {
      name: 'a proof awaiting review',
      overrides: { paymentSubmissions: [{ id: 'proof-id' }] },
    },
    {
      name: 'the required verified deposit',
      overrides: {
        payments: [
          {
            amount: new Prisma.Decimal('600.00'),
            voidedAt: null,
            refunds: [],
          },
        ],
      },
    },
  ])('keeps a reservation pending when it has $name', async ({ overrides }) => {
    database.reservation.findUnique.mockResolvedValue(
      overdueReservation(overrides),
    );

    await expect(service.expireOne(overdueReservation().id)).resolves.toBe(
      false,
    );
    expect(database.reservation.update).not.toHaveBeenCalled();
  });
});
