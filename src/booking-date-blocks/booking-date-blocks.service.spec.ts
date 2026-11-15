import { ConflictException } from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import type { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { BookingDateBlocksService } from './booking-date-blocks.service';

describe('BookingDateBlocksService', () => {
  const database = {
    bookingDateBlock: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new BookingDateBlocksService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );
  const actor: AccessTokenPayload = {
    sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    type: 'access',
    role: 'ADMIN',
    permissions: ['reservations:block-dates'],
    mustChangePassword: false,
  };
  const person = {
    id: actor.sub,
    firstName: 'Admin',
    lastName: 'User',
    email: 'admin@example.com',
  };

  function record(status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') {
    return {
      id: 'b0a6f1af-0ad4-4dfc-9c8e-f2f137c8ac31',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-04T00:00:00.000Z'),
      reason: null,
      status,
      createdAt: new Date('2026-11-14T00:00:00.000Z'),
      deactivatedAt:
        status === 'INACTIVE' ? new Date('2026-11-14T01:00:00.000Z') : null,
      updatedAt: new Date('2026-11-14T01:00:00.000Z'),
      createdBy: person,
      deactivatedBy: status === 'INACTIVE' ? person : null,
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
    database.bookingDateBlock.findFirst.mockResolvedValue(null);
    audit.record.mockResolvedValue(undefined);
  });

  it('creates an active block with an optional reason', async () => {
    database.bookingDateBlock.create.mockResolvedValue(record());

    const result = await service.create(
      actor,
      { startDate: '2026-12-01', endDate: '2026-12-04' },
      {},
    );

    expect(result).toMatchObject({
      startDate: '2026-12-01',
      endDate: '2026-12-04',
      reason: null,
      status: 'ACTIVE',
    });
    const createCalls = database.bookingDateBlock.create.mock
      .calls as unknown as Array<[{ data: Record<string, unknown> }]>;
    expect(createCalls[0]?.[0].data).toMatchObject({
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-04T00:00:00.000Z'),
      reason: null,
      createdByUserId: actor.sub,
    });
  });

  it('rejects overlapping active blocks but allows adjacent ranges', async () => {
    database.bookingDateBlock.findFirst.mockResolvedValue({
      id: 'existing',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-04T00:00:00.000Z'),
    });

    await expect(
      service.create(
        actor,
        { startDate: '2026-12-03', endDate: '2026-12-05' },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    database.bookingDateBlock.findFirst.mockResolvedValue(null);
    database.bookingDateBlock.create.mockResolvedValue(record());
    await expect(
      service.create(
        actor,
        { startDate: '2026-12-04', endDate: '2026-12-06' },
        {},
      ),
    ).resolves.toMatchObject({ status: 'ACTIVE' });
  });

  it('deactivates without requiring a deactivation reason', async () => {
    database.bookingDateBlock.findUnique.mockResolvedValue(record());
    database.bookingDateBlock.update.mockResolvedValue(record('INACTIVE'));

    const result = await service.deactivate(actor, record().id, {});

    expect(result.status).toBe('INACTIVE');
    const updateCalls = database.bookingDateBlock.update.mock
      .calls as unknown as Array<[{ data: Record<string, unknown> }]>;
    expect(updateCalls[0]?.[0].data).toMatchObject({
      status: 'INACTIVE',
      deactivatedByUserId: actor.sub,
    });
    expect(updateCalls[0]?.[0].data).not.toHaveProperty('deactivationReason');
  });
});
