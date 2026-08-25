import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationsService } from './reservations.service';

describe('ReservationsService availability', () => {
  const database = {
    package: { findFirst: jest.fn() },
    reservation: { aggregate: jest.fn() },
    reservationAccommodationRequirement: { groupBy: jest.fn() },
  };
  const service = new ReservationsService(database as unknown as PrismaService);

  beforeEach(() => jest.clearAllMocks());

  it('counts every blocking day-tour guest against the shared limit', async () => {
    database.package.findFirst.mockResolvedValue({
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      slug: 'basic-day-tour',
      type: 'DAY_TOUR',
      maxGuests: null,
      requirements: [],
    });
    database.reservation.aggregate.mockResolvedValue({
      _sum: { guestCount: 96 },
    });

    await expect(
      service.checkPackageAvailability('basic-day-tour', {
        startDate: '2026-09-05',
        guestCount: 5,
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        available: false,
        unavailableReasons: ['DAY_TOUR_CAPACITY_EXCEEDED'],
        dayTourCapacity: { limit: 100, reserved: 96, remaining: 4 },
      }),
    );
    expect(database.reservation.aggregate).toHaveBeenCalledWith({
      where: {
        packageType: 'DAY_TOUR',
        startDate: new Date('2026-09-05T00:00:00.000Z'),
        status: { in: ['PENDING', 'CONFIRMED'] },
      },
      _sum: { guestCount: true },
    });
  });

  it('checks overnight guest and accommodation capacity', async () => {
    database.package.findFirst.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      slug: 'family-overnight',
      type: 'OVERNIGHT',
      maxGuests: 8,
      requirements: [
        {
          quantity: 2,
          accommodationType: {
            id: 'ce56cc18-9272-490c-900a-c459db55fef5',
            name: 'Deluxe Room',
            _count: { units: 3 },
          },
        },
      ],
    });
    database.reservationAccommodationRequirement.groupBy.mockResolvedValue([
      {
        accommodationTypeId: 'ce56cc18-9272-490c-900a-c459db55fef5',
        _sum: { quantity: 2 },
      },
    ]);

    const result = await service.checkPackageAvailability('family-overnight', {
      startDate: '2026-09-05',
      endDate: '2026-09-07',
      guestCount: 8,
    });

    expect(result.available).toBe(false);
    expect(result.unavailableReasons).toEqual(['ACCOMMODATION_UNAVAILABLE']);
    expect(result.accommodationCapacity[0]).toEqual(
      expect.objectContaining({
        requiredUnits: 2,
        activeUnits: 3,
        reservedUnits: 2,
        availableUnits: 1,
      }),
    );
    expect(
      database.reservationAccommodationRequirement.groupBy,
    ).toHaveBeenCalledWith({
      by: ['accommodationTypeId'],
      where: {
        accommodationTypeId: {
          in: ['ce56cc18-9272-490c-900a-c459db55fef5'],
        },
        reservation: {
          status: { in: ['PENDING', 'CONFIRMED'] },
          startDate: { lt: new Date('2026-09-07T00:00:00.000Z') },
          endDate: { gt: new Date('2026-09-05T00:00:00.000Z') },
        },
      },
      _sum: { quantity: true },
    });
  });

  it('requires an end date for an overnight package', async () => {
    database.package.findFirst.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      slug: 'family-overnight',
      type: 'OVERNIGHT',
      maxGuests: 8,
      requirements: [],
    });

    await expect(
      service.checkPackageAvailability('family-overnight', {
        startDate: '2026-09-05',
        guestCount: 2,
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
