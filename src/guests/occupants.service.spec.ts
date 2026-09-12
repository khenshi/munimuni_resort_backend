import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { OccupantsService } from './occupants.service';

describe('OccupantsService', () => {
  const reservationId = 'ae453ebd-aec4-46bb-8329-b8d1b8b7fa80';
  const baseReservation = {
    id: reservationId,
    bookingReference: 'MUNI-A1B2C3D4E5F60708',
    guestCount: 2,
    startDate: new Date('2026-09-05T00:00:00.000Z'),
    status: 'CONFIRMED',
    occupants: [],
  };
  const database = {
    reservation: { findUnique: jest.fn(), findFirst: jest.fn() },
    reservationOccupant: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new OccupantsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );
  const actor = {
    sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
    sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    type: 'access' as const,
    role: 'FRONT_DESK',
    permissions: ['guests:update'],
    mustChangePassword: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
  });

  it('replaces occupants in input order and reports completeness', async () => {
    database.reservation.findUnique
      .mockResolvedValueOnce(baseReservation)
      .mockResolvedValueOnce({
        ...baseReservation,
        occupants: [
          {
            id: '0cbf350d-edcf-49d0-b596-6e42a45be829',
            firstName: 'Maria',
            lastName: 'Santos',
            category: 'ADULT',
            dateOfBirth: new Date('2000-09-05T00:00:00.000Z'),
            email: 'maria@example.com',
            phone: '+639171234567',
            position: 0,
          },
          {
            id: 'f752bec3-0aac-4efb-96a0-f9980a649531',
            firstName: 'Ana',
            lastName: 'Santos',
            category: 'MINOR',
            dateOfBirth: new Date('2015-04-12T00:00:00.000Z'),
            email: null,
            phone: null,
            position: 1,
          },
        ],
      });

    const result = await service.replaceForStaff(
      actor,
      reservationId,
      {
        occupants: [
          {
            firstName: 'Maria',
            lastName: 'Santos',
            category: 'ADULT',
            dateOfBirth: '2000-09-05',
            email: 'maria@example.com',
            phone: '+639171234567',
          },
          {
            firstName: 'Ana',
            lastName: 'Santos',
            category: 'MINOR',
            dateOfBirth: '2015-04-12',
          },
        ],
      },
      { ipAddress: '127.0.0.1' },
    );

    expect(database.reservationOccupant.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ reservationId, position: 0 }),
        expect.objectContaining({ reservationId, position: 1 }),
      ],
    });
    expect(result).toEqual(
      expect.objectContaining({
        expectedCount: 2,
        registeredCount: 2,
        complete: true,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reservation.occupants_replaced',
        details: { beforeCount: 0, afterCount: 2, complete: true },
      }),
      database,
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('Maria');
  });

  it('treats a guest turning 18 on arrival as an adult', async () => {
    database.reservation.findUnique
      .mockResolvedValueOnce(baseReservation)
      .mockResolvedValueOnce({ ...baseReservation, occupants: [] });

    await expect(
      service.replaceForStaff(
        actor,
        reservationId,
        {
          occupants: [
            {
              firstName: 'Birthday',
              lastName: 'Guest',
              category: 'ADULT',
              dateOfBirth: '2008-09-05',
            },
          ],
        },
        {},
      ),
    ).resolves.toEqual(expect.objectContaining({ complete: false }));
  });

  it('retrieves occupants only when public reservation proof matches', async () => {
    database.reservation.findFirst.mockResolvedValue(baseReservation);

    await expect(
      service.findPublic({
        bookingReference: baseReservation.bookingReference,
        email: 'maria@example.com',
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        bookingReference: baseReservation.bookingReference,
      }),
    );
    expect(database.reservation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          bookingReference: baseReservation.bookingReference,
          contactEmail: 'maria@example.com',
        },
      }),
    );

    database.reservation.findFirst.mockResolvedValue(null);
    await expect(
      service.findPublic({
        bookingReference: baseReservation.bookingReference,
        email: 'wrong@example.com',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('replaces a publicly proven guest list with an anonymous audit actor', async () => {
    database.reservation.findFirst.mockResolvedValue({ id: reservationId });
    database.reservation.findUnique
      .mockResolvedValueOnce(baseReservation)
      .mockResolvedValueOnce({ ...baseReservation, occupants: [] });

    await service.replacePublic(
      {
        bookingReference: baseReservation.bookingReference,
        email: 'maria@example.com',
        occupants: [],
      },
      { ipAddress: '127.0.0.1' },
    );

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: undefined,
        context: { ipAddress: '127.0.0.1' },
      }),
      database,
    );
  });

  it.each([
    {
      reservation: { ...baseReservation, guestCount: 1 },
      occupants: [
        { firstName: 'One', lastName: 'Guest', category: 'ADULT' as const },
        { firstName: 'Two', lastName: 'Guest', category: 'ADULT' as const },
      ],
    },
    {
      reservation: { ...baseReservation, status: 'CANCELLED' },
      occupants: [],
    },
    {
      reservation: baseReservation,
      occupants: [
        {
          firstName: 'Wrong',
          lastName: 'Category',
          category: 'MINOR' as const,
          dateOfBirth: '2000-01-01',
        },
      ],
    },
  ])(
    'rejects invalid replacement rules',
    async ({ reservation, occupants }) => {
      database.reservation.findUnique.mockResolvedValue(reservation);
      await expect(
        service.replaceForStaff(actor, reservationId, { occupants }, {}),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(database.reservationOccupant.deleteMany).not.toHaveBeenCalled();
    },
  );
  it.each(['CHECKED_OUT', 'EXPIRED'])(
    'rejects terminal %s guest edits before deletion',
    async (status) => {
      database.reservation.findUnique.mockResolvedValue({
        ...baseReservation,
        status,
      });
      await expect(
        service.replaceForStaff(actor, reservationId, { occupants: [] }, {}),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(database.reservationOccupant.deleteMany).not.toHaveBeenCalled();
    },
  );
  it('keeps a complete active-stay list during staff corrections and uses the shared reservation lock', async () => {
    const occupants = [
      {
        id: '0cbf350d-edcf-49d0-b596-6e42a45be829',
        firstName: 'One',
        lastName: 'Guest',
        category: 'ADULT',
        dateOfBirth: null,
        email: null,
        phone: null,
        position: 0,
      },
      {
        id: 'f752bec3-0aac-4efb-96a0-f9980a649531',
        firstName: 'Two',
        lastName: 'Guest',
        category: 'ADULT',
        dateOfBirth: null,
        email: null,
        phone: null,
        position: 1,
      },
    ];
    database.reservation.findUnique.mockResolvedValue({
      ...baseReservation,
      status: 'CHECKED_IN',
      occupants,
    });
    await expect(
      service.replaceForStaff(
        actor,
        reservationId,
        {
          occupants: occupants.map((item) => ({
            firstName: item.firstName,
            lastName: item.lastName,
            category: 'ADULT' as const,
          })),
        },
        {},
      ),
    ).resolves.toMatchObject({ complete: true });
    expect(JSON.stringify(database.$queryRaw.mock.calls)).toContain(
      `reservation:${reservationId}`,
    );
  });
  it('rejects incomplete staff replacement and all public replacement after arrival', async () => {
    database.reservation.findUnique.mockResolvedValue({
      ...baseReservation,
      status: 'CHECKED_IN',
    });
    await expect(
      service.replaceForStaff(actor, reservationId, { occupants: [] }, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    database.reservation.findFirst.mockResolvedValue({ id: reservationId });
    await expect(
      service.replacePublic(
        {
          bookingReference: baseReservation.bookingReference,
          email: 'maria@example.com',
          occupants: [
            { firstName: 'One', lastName: 'Guest', category: 'ADULT' },
            { firstName: 'Two', lastName: 'Guest', category: 'ADULT' },
          ],
        },
        {},
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(database.reservationOccupant.deleteMany).not.toHaveBeenCalled();
  });
});
