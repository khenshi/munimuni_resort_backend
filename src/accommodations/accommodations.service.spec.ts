import { BadRequestException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import {
  AccommodationTypeStatus,
  AccommodationUnitStatus,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { AccommodationsService } from './accommodations.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['accommodations:update'],
  mustChangePassword: false,
};

describe('AccommodationsService', () => {
  const findAccommodationTypes = jest.fn<Promise<unknown[]>, [unknown]>();
  const findAccommodationUnit = jest.fn<Promise<unknown>, [unknown]>();
  const database = {
    accommodationType: {
      findMany: findAccommodationTypes,
    },
    accommodationUnit: {
      findUnique: findAccommodationUnit,
      count: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new AccommodationsService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.$transaction.mockImplementation(
      async (operation: unknown): Promise<unknown> => {
        if (typeof operation === 'function') {
          return (operation as (transaction: typeof database) => unknown)(
            database,
          );
        }
        return Promise.all(operation as Promise<unknown>[]);
      },
    );
  });

  it('requires an accommodation type to be created as inactive', async () => {
    await expect(
      service.createType(
        actor,
        {
          name: 'Deluxe Room',
          maxGuests: 4,
          status: AccommodationTypeStatus.ACTIVE,
          amenityIds: [],
        },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('prevents removal of the last active unit from an active type', async () => {
    database.accommodationUnit.findUnique.mockResolvedValue({
      id: '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
      code: 'D-01',
      name: 'Deluxe Room 1',
      description: null,
      status: AccommodationUnitStatus.ACTIVE,
      accommodationType: {
        id: 'ce56cc18-9272-490c-900a-c459db55fef5',
        name: 'Deluxe Room',
        maxGuests: 4,
        status: AccommodationTypeStatus.ACTIVE,
      },
      createdAt: new Date('2026-08-20T08:00:00.000Z'),
      updatedAt: new Date('2026-08-20T08:00:00.000Z'),
    });
    database.accommodationUnit.count.mockResolvedValue(0);

    await expect(
      service.updateUnit(
        actor,
        '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
        { status: AccommodationUnitStatus.MAINTENANCE },
        {},
      ),
    ).rejects.toThrow(
      'An active accommodation type must retain at least one active unit',
    );
    expect(database.accommodationUnit.update).not.toHaveBeenCalled();
  });

  it('only queries active types with active units for the public catalog', async () => {
    database.accommodationType.findMany.mockResolvedValue([]);

    await expect(service.listPublicTypes()).resolves.toEqual({ data: [] });
    expect(database.accommodationType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: AccommodationTypeStatus.ACTIVE,
          units: { some: { status: AccommodationUnitStatus.ACTIVE } },
        },
      }),
    );
  });

  it('returns ordered provider-safe images in accommodation responses', async () => {
    database.accommodationType.findMany.mockResolvedValue([
      {
        id: 'ce56cc18-9272-490c-900a-c459db55fef5',
        name: 'Deluxe Room',
        description: 'Pool-facing room',
        maxGuests: 4,
        status: AccommodationTypeStatus.ACTIVE,
        amenities: [],
        images: [
          {
            id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
            secureUrl:
              'https://res.cloudinary.com/test/image/upload/deluxe-room.jpg',
            width: 1600,
            height: 1200,
            format: 'jpg',
            altText: 'Deluxe room facing the pool',
            position: 0,
            isCover: true,
          },
        ],
        _count: { units: 2 },
        units: [{ id: '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43' }],
        createdAt: new Date('2026-08-20T08:00:00.000Z'),
        updatedAt: new Date('2026-08-27T08:00:00.000Z'),
      },
    ]);

    const response = await service.listPublicTypes();

    expect(response.data[0]?.images).toEqual([
      {
        id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
        url: 'https://res.cloudinary.com/test/image/upload/deluxe-room.jpg',
        width: 1600,
        height: 1200,
        format: 'jpg',
        altText: 'Deluxe room facing the pool',
        position: 0,
        isCover: true,
      },
    ]);
    expect(response.data[0]?.images[0]).not.toHaveProperty('publicId');
    expect(response.data[0]?.images[0]).not.toHaveProperty('providerAssetId');
    const query = findAccommodationTypes.mock.calls[0]?.[0];
    expect(query).toHaveProperty('select.images.orderBy', [
      { position: 'asc' },
      { id: 'asc' },
    ]);
  });

  it('inherits ordered type images in accommodation unit responses', async () => {
    findAccommodationUnit.mockResolvedValue({
      id: '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
      code: 'D-01',
      name: 'Deluxe Room 1',
      description: null,
      status: AccommodationUnitStatus.ACTIVE,
      accommodationType: {
        id: 'ce56cc18-9272-490c-900a-c459db55fef5',
        name: 'Deluxe Room',
        maxGuests: 4,
        status: AccommodationTypeStatus.ACTIVE,
        images: [
          {
            id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
            secureUrl:
              'https://res.cloudinary.com/test/image/upload/deluxe-room.jpg',
            width: 1600,
            height: 1200,
            format: 'jpg',
            altText: null,
            position: 0,
            isCover: true,
            providerAssetId: 'must-not-leak',
            publicId: 'must-not-leak',
          },
        ],
      },
      createdAt: new Date('2026-08-20T08:00:00.000Z'),
      updatedAt: new Date('2026-08-27T08:00:00.000Z'),
    });

    const response = await service.getUnit(
      '88c9c5ef-d0ec-45dd-94eb-ac36d8eb0b43',
    );

    expect(response.images).toEqual([
      {
        id: 'd7236e2e-9f0f-4536-97d2-7dcde7312d33',
        url: 'https://res.cloudinary.com/test/image/upload/deluxe-room.jpg',
        width: 1600,
        height: 1200,
        format: 'jpg',
        altText: null,
        position: 0,
        isCover: true,
      },
    ]);
    expect(response.accommodationType).not.toHaveProperty('images');
    expect(response.images[0]).not.toHaveProperty('providerAssetId');
    expect(response.images[0]).not.toHaveProperty('publicId');
    expect(findAccommodationUnit.mock.calls[0]?.[0]).toHaveProperty(
      'select.accommodationType.select.images.orderBy',
      [{ position: 'asc' }, { id: 'asc' }],
    );
  });
});
