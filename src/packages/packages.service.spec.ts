import { CatalogCacheService } from '../common/cache/catalog-cache.service';
import { BadRequestException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PackagesService } from './packages.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['packages:create'],
  mustChangePassword: false,
};
const context = { ipAddress: '127.0.0.1', userAgent: 'test' };
const accommodationTypeId = 'ce56cc18-9272-490c-900a-c459db55fef5';

describe('PackagesService', () => {
  const findPackage = jest.fn<Promise<unknown>, [unknown]>();
  const database = {
    package: {
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: findPackage,
      findFirst: jest.fn(),
    },
    packagePriceRule: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    accommodationType: {
      findMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new PackagesService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
    {
      afterCommit: async (_families: unknown, work: () => Promise<unknown>) =>
        work(),
      read: async (
        _family: unknown,
        _inputs: unknown,
        _schema: unknown,
        loader: () => Promise<unknown>,
      ) => loader(),
    } as unknown as CatalogCacheService,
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

  it('rejects changing a package unit while an active rule is incompatible', async () => {
    findPackage.mockResolvedValue({
      id: 'package',
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
      basePrice: new Prisma.Decimal('250'),
      includedGuests: null,
      maxGuests: null,
      status: 'DRAFT',
      requirements: [],
    });
    database.packagePriceRule.findFirst.mockResolvedValue({ id: 'rule' });
    await expect(
      service.update(
        actor,
        'package',
        { pricingMode: 'FIXED', includedGuests: 2 },
        context,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(database.package.update).not.toHaveBeenCalled();
    expect(database.packagePriceRule.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          unit: { not: 'PER_PACKAGE' },
        }) as unknown,
      }),
    );
  });

  it('creates an entrance-only day tour without accommodations or inclusions', async () => {
    database.package.create.mockResolvedValue({
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      name: 'Basic Day Tour',
      slug: 'basic-day-tour',
      shortDescription: null,
      description: null,
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
      basePrice: new Prisma.Decimal('250.00'),
      includedGuests: null,
      maxGuests: null,
      status: 'DRAFT',
      requirements: [],
      inclusions: [],
      images: [],
      createdAt: new Date('2026-08-21T08:00:00.000Z'),
      updatedAt: new Date('2026-08-21T08:00:00.000Z'),
    });

    const result = await service.create(
      actor,
      {
        name: 'Basic Day Tour',
        slug: 'basic-day-tour',
        type: 'DAY_TOUR',
        pricingMode: 'PER_PERSON',
        basePrice: '250.00',
        status: 'DRAFT',
        requirements: [],
        inclusions: [],
      },
      context,
    );

    expect(result.basePrice).toBe('250.00');
    expect(database.accommodationType.findMany).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PACKAGE_CREATED',
        targetType: 'PACKAGE',
      }),
      database,
    );
  });

  it('creates a fixed day-tour package with a good-for guest count', async () => {
    database.package.create.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      name: 'Family Day Tour',
      slug: 'family-day-tour',
      shortDescription: null,
      description: null,
      type: 'DAY_TOUR',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal('2500.00'),

      includedGuests: 10,
      maxGuests: null,
      status: 'DRAFT',
      requirements: [],
      inclusions: [],
      images: [],
      createdAt: new Date('2026-08-25T08:00:00.000Z'),
      updatedAt: new Date('2026-08-25T08:00:00.000Z'),
    });

    const result = await service.create(
      actor,
      {
        name: 'Family Day Tour',
        slug: 'family-day-tour',
        type: 'DAY_TOUR',
        pricingMode: 'FIXED',
        basePrice: '2500.00',
        includedGuests: 10,
        status: 'DRAFT',
        requirements: [],
        inclusions: [],
      },
      context,
    );

    expect(result).toEqual(
      expect.objectContaining({
        basePrice: '2500.00',
        includedGuests: 10,
        maxGuests: null,
      }),
    );
    expect(database.accommodationType.findMany).not.toHaveBeenCalled();
  });

  it('allows a fixed day-tour package to include zero guests', async () => {
    database.package.create.mockResolvedValue({
      id: '1dd95db8-50b9-439d-b42a-78d29ba7412b',
      name: 'Entrance Add-on Day Tour',
      slug: 'entrance-add-on-day-tour',
      shortDescription: null,
      description: null,
      type: 'DAY_TOUR',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal('1500.00'),
      additionalGuestPrice: null,
      includedGuests: 0,
      maxGuests: null,
      status: 'DRAFT',
      requirements: [],
      inclusions: [],
      images: [],
      createdAt: new Date('2026-08-25T08:00:00.000Z'),
      updatedAt: new Date('2026-08-25T08:00:00.000Z'),
    });

    await expect(
      service.create(
        actor,
        {
          name: 'Entrance Add-on Day Tour',
          slug: 'entrance-add-on-day-tour',
          type: 'DAY_TOUR',
          pricingMode: 'FIXED',
          basePrice: '1500.00',
          includedGuests: 0,
          status: 'DRAFT',
          requirements: [],
          inclusions: [],
        },
        context,
      ),
    ).resolves.toEqual(expect.objectContaining({ includedGuests: 0 }));
  });

  it('rejects activation when an accommodation type is unavailable', async () => {
    database.accommodationType.findMany.mockResolvedValue([
      {
        id: accommodationTypeId,
        name: 'Deluxe Room',
        maxGuests: 4,
        status: 'INACTIVE',
        _count: { units: 2 },
      },
    ]);

    await expect(
      service.create(
        actor,
        {
          name: 'Family Overnight',
          slug: 'family-overnight',
          type: 'OVERNIGHT',
          pricingMode: 'FIXED',
          basePrice: '12000.00',
          additionalGuestPrice: '500.00',
          includedGuests: 4,
          maxGuests: 8,
          status: 'ACTIVE',
          requirements: [{ accommodationTypeId, quantity: 2 }],
          inclusions: [],
        },
        context,
      ),
    ).rejects.toThrow('Active package requirement is unavailable: Deluxe Room');
    expect(database.package.create).not.toHaveBeenCalled();
  });

  it('rejects a guest limit above the accommodation capacity', async () => {
    database.accommodationType.findMany.mockResolvedValue([
      {
        id: accommodationTypeId,
        name: 'Deluxe Room',
        maxGuests: 4,
        status: 'ACTIVE',
        _count: { units: 1 },
      },
    ]);

    await expect(
      service.create(
        actor,
        {
          name: 'Invalid Overnight',
          slug: 'invalid-overnight',
          type: 'OVERNIGHT',
          pricingMode: 'FIXED',
          basePrice: '6000.00',
          additionalGuestPrice: '500.00',
          includedGuests: 4,
          maxGuests: 5,
          status: 'DRAFT',
          requirements: [{ accommodationTypeId, quantity: 1 }],
          inclusions: [],
        },
        context,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(database.package.create).not.toHaveBeenCalled();
  });

  it('filters the public catalog to active packages with active types', async () => {
    database.package.findMany.mockResolvedValue([]);
    database.package.count.mockResolvedValue(0);

    await expect(
      service.findPublic({ type: 'OVERNIGHT', page: 1, limit: 20 }),
    ).resolves.toEqual({
      data: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    expect(database.package.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          type: 'OVERNIGHT',
          status: 'ACTIVE',
          requirements: {
            every: { accommodationType: { status: 'ACTIVE' } },
          },
        },
      }),
    );
  });

  it('returns package and requirement images to staff and public clients', async () => {
    const record = {
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      name: 'Basic Day Tour',
      slug: 'basic-day-tour',
      shortDescription: null,
      description: null,
      type: 'DAY_TOUR',
      pricingMode: 'PER_PERSON',
      basePrice: new Prisma.Decimal('250.00'),
      includedGuests: null,
      maxGuests: null,
      status: 'ACTIVE',
      requirements: [
        {
          accommodationType: {
            id: accommodationTypeId,
            name: 'Deluxe Room',
            maxGuests: 4,
            status: 'ACTIVE',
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
          },
          quantity: 2,
        },
      ],
      inclusions: [],
      images: [
        {
          id: '37d80af8-0542-45c8-a8c3-ea4bcba47725',
          secureUrl:
            'https://res.cloudinary.com/test/image/upload/package-cover.jpg',
          width: 1600,
          height: 1200,
          format: 'jpg',
          altText: 'Package cover',
          position: 0,
          isCover: true,
        },
      ],
      createdAt: new Date('2026-08-27T08:00:00.000Z'),
      updatedAt: new Date('2026-08-27T08:00:00.000Z'),
    };
    database.package.findUnique.mockResolvedValue(record);
    database.package.findFirst.mockResolvedValue(record);

    const staff = await service.findOne(record.id);
    const publicPackage = await service.findPublicBySlug(record.slug);

    const staffQuery = findPackage.mock.calls[0]?.[0];
    expect(staffQuery).toHaveProperty(
      'select.requirements.select.accommodationType.select.images.orderBy',
      [{ position: 'asc' }, { id: 'asc' }],
    );

    expect(staff.images).toEqual([
      {
        id: '37d80af8-0542-45c8-a8c3-ea4bcba47725',
        url: 'https://res.cloudinary.com/test/image/upload/package-cover.jpg',
        width: 1600,
        height: 1200,
        format: 'jpg',
        altText: 'Package cover',
        position: 0,
        isCover: true,
      },
    ]);
    expect(publicPackage.images).toEqual(staff.images);
    expect(staff.requirements[0]?.accommodationType.images).toEqual([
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
    expect(publicPackage.requirements[0]?.accommodationType.images).toEqual(
      staff.requirements[0]?.accommodationType.images,
    );
    expect(
      staff.requirements[0]?.accommodationType.images[0],
    ).not.toHaveProperty('providerAssetId');
    expect(staff.images[0]).not.toHaveProperty('providerAssetId');
    expect(staff.images[0]).not.toHaveProperty('publicId');
  });

  it('returns accommodation cover data when a package has no package images', async () => {
    const record = {
      id: 'a909eb13-c9a5-40b3-9d59-e6ef42c1ef38',
      name: 'Family Overnight Package',
      slug: 'family-overnight-package',
      shortDescription: 'Overnight stay for families',
      description: null,
      type: 'OVERNIGHT',
      pricingMode: 'FIXED',
      basePrice: new Prisma.Decimal('12500.00'),

      includedGuests: null,
      maxGuests: 8,
      status: 'ACTIVE',
      requirements: [
        {
          accommodationType: {
            id: accommodationTypeId,
            name: 'Deluxe Room',
            maxGuests: 4,
            status: 'ACTIVE',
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
          },
          quantity: 2,
        },
      ],
      inclusions: [],
      images: [],
      createdAt: new Date('2026-08-27T08:00:00.000Z'),
      updatedAt: new Date('2026-08-27T08:00:00.000Z'),
    };
    database.package.findFirst.mockResolvedValue(record);

    const response = await service.findPublicBySlug(record.slug);

    expect(response.images).toEqual([]);
    expect(response.requirements).toEqual([
      {
        accommodationType: {
          id: accommodationTypeId,
          name: 'Deluxe Room',
          maxGuests: 4,
          images: [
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
          ],
        },
        quantity: 2,
      },
    ]);
    expect(response.requirements[0]?.accommodationType.images[0]).toEqual(
      expect.objectContaining({ position: 0, isCover: true }),
    );
  });
});
