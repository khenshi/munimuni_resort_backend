import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { AccessTokenPayload } from '../auth/auth.types';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { AdditionalChargesService } from './additional-charges.service';
import { CreateAdditionalChargeDto } from './dto/additional-charges.dto';

const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
const bookingExtraId = '0cbf350d-edcf-49d0-b596-6e42a45be829';
const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'FRONT_DESK',
  permissions: ['reservations:update'],
  mustChangePassword: false,
} satisfies AccessTokenPayload;
const recordedBy = {
  id: actor.sub,
  firstName: 'Ana',
  lastName: 'Reyes',
  email: 'ana@example.com',
};

const charge = (overrides: Record<string, unknown> = {}) => ({
  id: '9bd846a6-13e0-47d3-8fd8-f79bfa2215bc',
  reservationId,
  bookingExtraId,
  name: 'Extra towel',
  description: 'One additional towel',
  quantity: 2,
  unitPrice: new Prisma.Decimal('75.00'),
  subtotal: new Prisma.Decimal('150.00'),
  createdAt: new Date('2026-09-13T02:00:00.000Z'),
  recordedBy,
  ...overrides,
});

describe('AdditionalChargesService', () => {
  const database = {
    reservationAdditionalCharge: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    reservation: { findUnique: jest.fn() },
    bookingExtra: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new AdditionalChargesService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );
  const dto = CreateAdditionalChargeDto.schema.parse({
    bookingExtraId,
    name: 'Extra towel',
    description: 'One additional towel',
    quantity: 2,
    unitPrice: '75.00',
    idempotencyKey: '260dd52d-3c2c-46de-86f7-44b40ccaf94d',
  });

  beforeEach(() => {
    jest.resetAllMocks();
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    database.reservation.findUnique.mockResolvedValue({
      id: reservationId,
      status: 'CONFIRMED',
    });
    database.bookingExtra.findUnique.mockResolvedValue({ id: bookingExtraId });
    database.reservationAdditionalCharge.findUnique.mockResolvedValue(null);
    database.reservationAdditionalCharge.create.mockResolvedValue(charge());
  });

  it('records an approved immutable charge and audits the safe amount', async () => {
    const result = await service.add(actor, reservationId, dto, {
      ipAddress: '127.0.0.1',
    });

    expect(result).toMatchObject({
      reservationId,
      name: 'Extra towel',
      quantity: 2,
      unitPrice: '75.00',
      subtotal: '150.00',
    });
    expect(database.$queryRaw).toHaveBeenCalledTimes(1);
    expect(database.reservationAdditionalCharge.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reservationId,
          quantity: 2,
          unitPrice: new Prisma.Decimal('75.00'),
          subtotal: new Prisma.Decimal('150.00'),
          recordedByUserId: actor.sub,
        }) as unknown,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reservation.additional_charge_added',
        targetType: 'RESERVATION_ADDITIONAL_CHARGE',
        details: expect.objectContaining({
          reservationId,
          subtotal: '150.00',
        }) as unknown,
      }),
      database,
    );
  });

  it('replays an identical idempotent add without creating or auditing again', async () => {
    await service.add(actor, reservationId, dto, {});
    const createCalls = database.reservationAdditionalCharge.create.mock
      .calls as unknown as Array<
      [{ data: { idempotencyFingerprint: string } }]
    >;
    const createInput = createCalls[0][0];
    const fingerprint = createInput.data.idempotencyFingerprint;
    jest.clearAllMocks();
    database.reservation.findUnique.mockResolvedValue({
      id: reservationId,
      status: 'CONFIRMED',
    });
    database.reservationAdditionalCharge.findUnique.mockReset();
    database.reservationAdditionalCharge.findUnique
      .mockResolvedValueOnce(charge({ idempotencyFingerprint: fingerprint }))
      .mockResolvedValueOnce({ idempotencyFingerprint: fingerprint });

    await service.add(actor, reservationId, dto, {});
    expect(database.reservationAdditionalCharge.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects inactive reservations and missing catalog extras', async () => {
    database.reservation.findUnique.mockResolvedValue({
      id: reservationId,
      status: 'CHECKED_OUT',
    });
    await expect(
      service.add(actor, reservationId, dto, {}),
    ).rejects.toBeInstanceOf(BadRequestException);

    database.reservation.findUnique.mockResolvedValue({
      id: reservationId,
      status: 'CHECKED_IN',
    });
    database.bookingExtra.findUnique.mockResolvedValue(null);
    await expect(
      service.add(actor, reservationId, dto, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('audits declines without creating a financial charge row', async () => {
    const result = await service.decline(
      actor,
      reservationId,
      {
        name: 'Pool towel',
        description: 'Requested at arrival',
        reason: 'Guest declined the posted price',
      },
      {},
    );

    expect(result).toEqual({ declined: true });
    expect(database.reservationAdditionalCharge.create).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reservation.additional_charge_declined',
        targetType: 'RESERVATION',
        targetId: reservationId,
      }),
    );
  });
});
