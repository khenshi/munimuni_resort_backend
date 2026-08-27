import { ConflictException, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GuestsService } from './guests.service';

describe('GuestsService', () => {
  const profile = {
    id: '8fec9ab6-14e6-4b1a-8192-bd797693369e',
    firstName: 'Maria',
    lastName: 'Santos',
    email: 'maria@example.com',
    phone: '+639171234567',
    address: null,
    reservations: [{ createdAt: new Date('2026-08-27T08:00:00.000Z') }],
    _count: { reservations: 2 },
    createdAt: new Date('2026-08-25T08:00:00.000Z'),
    updatedAt: new Date('2026-08-27T08:00:00.000Z'),
  };
  const prisma = {
    guestProfile: {
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new GuestsService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((input: unknown) =>
      Array.isArray(input)
        ? Promise.all(input)
        : Promise.resolve(
            (input as (transaction: typeof prisma) => unknown)(prisma),
          ),
    );
  });

  it('searches profiles and returns compact reservation metadata', async () => {
    prisma.guestProfile.findMany.mockResolvedValue([profile]);
    prisma.guestProfile.count.mockResolvedValue(1);

    await expect(
      service.findAll({ search: 'maria', page: 1, limit: 20 }),
    ).resolves.toEqual({
      data: [
        expect.objectContaining({
          id: profile.id,
          reservationCount: 2,
          lastReservationAt: '2026-08-27T08:00:00.000Z',
        }),
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    const findCall = prisma.guestProfile.findMany.mock.calls[0] as unknown as [
      { where: { OR: unknown[] } },
    ];
    expect(findCall[0].where.OR).toEqual(
      expect.arrayContaining([
        { email: { contains: 'maria', mode: 'insensitive' } },
        { phone: { contains: 'maria' } },
      ]),
    );
  });

  it('returns reservation history without rewriting snapshots', async () => {
    prisma.guestProfile.findUnique.mockResolvedValue({
      ...profile,
      reservations: [
        {
          id: 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80',
          bookingReference: 'MUNI-ABCD1234EF567890',
          packageName: 'Family Overnight Package',
          startDate: new Date('2026-09-05T00:00:00.000Z'),
          endDate: new Date('2026-09-07T00:00:00.000Z'),
          guestCount: 4,
          status: 'CONFIRMED',
          totalAmount: new Prisma.Decimal('5000.00'),
          createdAt: new Date('2026-08-27T08:00:00.000Z'),
        },
      ],
    });

    const result = await service.findOne(profile.id);
    expect(result.reservations[0]).toEqual(
      expect.objectContaining({
        startDate: '2026-09-05',
        endDate: '2026-09-07',
        totalAmount: '5000.00',
      }),
    );
  });

  it('audits changed field names without personal values', async () => {
    prisma.guestProfile.findUnique.mockResolvedValue(profile);
    prisma.guestProfile.update.mockResolvedValue({
      ...profile,
      address: 'San Pablo City, Laguna',
    });

    await service.update(
      {
        sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
        sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
        type: 'access',
        role: 'MANAGER',
        permissions: ['guests:update'],
        mustChangePassword: false,
      },
      profile.id,
      { address: 'San Pablo City, Laguna' },
      { ipAddress: '127.0.0.1' },
    );

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'guest.profile_updated',
        targetId: profile.id,
        details: { changedFields: ['address'] },
      }),
      prisma,
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      'San Pablo City',
    );
  });

  it('maps missing and duplicate profiles to intentional errors', async () => {
    prisma.guestProfile.findUnique.mockResolvedValueOnce(null);
    await expect(service.findOne(profile.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    prisma.guestProfile.findUnique.mockResolvedValue(profile);
    prisma.guestProfile.update.mockRejectedValue({ code: 'P2002' });
    await expect(
      service.update(
        {
          sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
          sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
          type: 'access',
          role: 'MANAGER',
          permissions: ['guests:update'],
          mustChangePassword: false,
        },
        profile.id,
        { email: 'other@example.com' },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
