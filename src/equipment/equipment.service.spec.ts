import { BadRequestException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EquipmentService } from './equipment.service';

const actor = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access' as const,
  role: 'ADMIN',
  permissions: ['equipment:create', 'equipment:update'],
  mustChangePassword: false,
};
const context = { ipAddress: '127.0.0.1', userAgent: 'test' };
const categoryId = 'e6734efe-802d-4c48-85cc-b8ee524c23c4';

describe('EquipmentService', () => {
  const database = {
    equipmentRental: { findMany: jest.fn().mockResolvedValue([]) },
    equipmentRentalAssetOccupancy: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    equipmentRentalAssetAssignment: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    equipmentCategory: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    equipmentType: {
      create: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    equipmentAsset: {
      create: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new EquipmentService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    database.equipmentRental.findMany.mockResolvedValue([]);
    database.equipmentRentalAssetOccupancy.findUnique.mockResolvedValue(null);
    database.equipmentRentalAssetAssignment.findFirst.mockResolvedValue(null);
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
  });

  it('starts quantity-tracked equipment inactive with zero stock', async () => {
    database.equipmentCategory.findFirst.mockResolvedValue({ id: categoryId });
    database.equipmentType.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => ({
        id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
        ...data,
        description: null,
        capacity: null,
        rentalPrice: null,
        pricingMode: null,
        category: { id: categoryId, name: 'Safety', isActive: true },
        _count: { assets: 0 },
        assets: [],
        images: [],
        createdAt: new Date('2026-08-21T08:00:00.000Z'),
        updatedAt: new Date('2026-08-21T08:00:00.000Z'),
      }),
    );

    const result = await service.createType(
      actor,
      {
        categoryId,
        name: 'Life Vest',
        trackingMode: 'QUANTITY',
        isRentable: false,
      },
      context,
    );

    expect(result.status).toBe('INACTIVE');
    expect(result.stock).toEqual({
      total: 0,
      unavailable: 0,
      rented: 0,
      available: 0,
    });
    // Jest's generic mock call storage is `any`; the service input shape is asserted here.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    const createInput = database.equipmentType.create.mock.calls[0][0] as {
      data: { totalQuantity: number; unavailableQuantity: number };
    };
    expect(createInput.data.totalQuantity).toBe(0);
    expect(createInput.data.unavailableQuantity).toBe(0);
  });

  it('merges interval edits against the saved rate and rejects missing minutes', async () => {
    const record = {
      id: categoryId,
      name: 'Kayak',
      description: null,
      trackingMode: 'INDIVIDUAL',
      capacity: 1,
      isRentable: true,
      rentalPrice: new Prisma.Decimal('50.00'),
      pricingMode: 'PER_INTERVAL',
      rentalIntervalMinutes: 3,
      totalQuantity: null,
      unavailableQuantity: null,
      status: 'INACTIVE',
      category: { id: categoryId, name: 'Water', isActive: true },
      _count: { assets: 0 },
      assets: [],
      images: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    database.equipmentType.findUnique.mockResolvedValue(record);
    database.equipmentType.update.mockResolvedValue({
      ...record,
      rentalIntervalMinutes: 10,
    });
    await expect(
      service.updateType(
        actor,
        categoryId,
        { rentalIntervalMinutes: 10 },
        context,
      ),
    ).resolves.toMatchObject({
      rentalIntervalMinutes: 10,
      rentalPrice: '50.00',
      pricingMode: 'PER_INTERVAL',
    });
    const calls = database.equipmentType.update.mock.calls as unknown as [
      { data: { rentalIntervalMinutes: number } },
    ][];
    expect(calls[0][0].data.rentalIntervalMinutes).toBe(10);
    database.equipmentType.findUnique.mockResolvedValue({
      ...record,
      pricingMode: 'PER_HOUR',
      rentalIntervalMinutes: null,
    });
    await expect(
      service.updateType(
        actor,
        categoryId,
        { pricingMode: 'PER_INTERVAL' },
        context,
      ),
    ).rejects.toThrow('Interval pricing requires minutes');
  });

  it('prevents stock reductions below outstanding rented quantity and reports rented stock separately', async () => {
    const record = {
      id: categoryId,
      name: 'Vests',
      description: null,
      trackingMode: 'QUANTITY',
      capacity: null,
      isRentable: true,
      rentalPrice: new Prisma.Decimal('50'),
      rentalIntervalMinutes: null,
      pricingMode: 'PER_USE',
      totalQuantity: 10,
      unavailableQuantity: 2,
      status: 'ACTIVE',
      category: { id: categoryId, name: 'Safety', isActive: true },
      _count: { assets: 0 },
      assets: [],
      images: [],
      rentals: [{ quantity: 5, returnedQuantity: 1 }],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    database.equipmentType.findUnique.mockResolvedValue(record);
    database.equipmentRental.findMany.mockResolvedValue(record.rentals);
    await expect(
      service.updateStock(
        actor,
        categoryId,
        { totalQuantity: 5, unavailableQuantity: 2 },
        context,
      ),
    ).rejects.toThrow('lower than outstanding');
    expect(database.equipmentType.update).not.toHaveBeenCalled();
    expect((await service.getType(categoryId)).stock).toEqual({
      total: 10,
      unavailable: 2,
      rented: 4,
      available: 4,
    });
    await expect(
      service.updateType(actor, categoryId, { status: 'INACTIVE' }, context),
    ).rejects.toThrow('Return outstanding');
    await expect(
      service.updateType(actor, categoryId, { isRentable: false }, context),
    ).rejects.toThrow('Return outstanding');
  });
  it('prevents maintenance/type/identity edits to a physically rented asset', async () => {
    database.equipmentAsset.findUnique.mockResolvedValue({
      id: categoryId,
      status: 'AVAILABLE',
      condition: 'GOOD',
      equipmentType: { id: categoryId, status: 'ACTIVE' },
    });
    database.equipmentRentalAssetOccupancy.findUnique.mockResolvedValue({
      rentalId: categoryId,
    });
    await expect(
      service.updateAsset(
        actor,
        categoryId,
        { status: 'MAINTENANCE' },
        context,
      ),
    ).rejects.toThrow('Return rented');
    expect(database.equipmentAsset.update).not.toHaveBeenCalled();
  });
  it('does not deactivate a category that still has active types', async () => {
    database.equipmentCategory.findUnique.mockResolvedValue({
      id: categoryId,
      name: 'Water Sports',
      description: null,
      isActive: true,
      _count: { types: 1 },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    database.equipmentType.count.mockResolvedValue(1);

    await expect(
      service.updateCategory(actor, categoryId, { isActive: false }, context),
    ).rejects.toThrow(BadRequestException);
    expect(database.equipmentCategory.update).not.toHaveBeenCalled();
  });

  it('does not activate an equipment type without available stock', async () => {
    database.equipmentType.findUnique.mockResolvedValue({
      id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
      name: 'Single Kayak',
      description: null,
      trackingMode: 'INDIVIDUAL',
      capacity: 1,
      isRentable: true,
      rentalPrice: new Prisma.Decimal('350.00'),
      pricingMode: 'PER_HOUR',
      totalQuantity: null,
      unavailableQuantity: null,
      status: 'INACTIVE',
      category: { id: categoryId, name: 'Water Sports', isActive: true },
      _count: { assets: 0 },
      assets: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    database.equipmentCategory.findFirst.mockResolvedValue({ id: categoryId });

    await expect(
      service.updateType(
        actor,
        '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
        { status: 'ACTIVE' },
        context,
      ),
    ).rejects.toThrow('Equipment requires available stock before activation');
    expect(database.equipmentType.update).not.toHaveBeenCalled();
  });

  it('rejects stock updates for individually tracked equipment', async () => {
    database.equipmentType.findUnique.mockResolvedValue({
      trackingMode: 'INDIVIDUAL',
    });

    await expect(
      service.updateStock(
        actor,
        '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
        { totalQuantity: 4, unavailableQuantity: 1 },
        context,
      ),
    ).rejects.toThrow(
      'Stock counts can only be updated for quantity-tracked equipment',
    );
    expect(database.equipmentType.update).not.toHaveBeenCalled();
  });

  it('rejects assets assigned to quantity-tracked equipment', async () => {
    database.equipmentType.findUnique.mockResolvedValue({
      trackingMode: 'QUANTITY',
    });

    await expect(
      service.createAsset(
        actor,
        {
          equipmentTypeId: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
          code: 'VEST-001',
          condition: 'GOOD',
          status: 'AVAILABLE',
        },
        context,
      ),
    ).rejects.toThrow(
      'Assets can only belong to individually tracked equipment',
    );
    expect(database.equipmentAsset.create).not.toHaveBeenCalled();
  });

  it('keeps at least one available asset on an active type', async () => {
    database.equipmentAsset.findUnique.mockResolvedValue({
      id: '61532103-f237-4b09-883f-04c20d969e27',
      code: 'KAYAK-001',
      condition: 'GOOD',
      status: 'AVAILABLE',
      notes: null,
      equipmentType: {
        id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
        name: 'Single Kayak',
        trackingMode: 'INDIVIDUAL',
        status: 'ACTIVE',
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    database.equipmentAsset.count.mockResolvedValue(0);

    await expect(
      service.updateAsset(
        actor,
        '61532103-f237-4b09-883f-04c20d969e27',
        { status: 'MAINTENANCE' },
        context,
      ),
    ).rejects.toThrow('Active equipment must retain an available asset');
    expect(database.equipmentAsset.update).not.toHaveBeenCalled();
  });

  it('returns ordered provider-safe images on an equipment type', async () => {
    database.equipmentType.findUnique.mockResolvedValue({
      id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
      name: 'Single Kayak',
      description: null,
      trackingMode: 'INDIVIDUAL',
      capacity: 1,
      isRentable: true,
      rentalPrice: new Prisma.Decimal('350.00'),
      pricingMode: 'PER_HOUR',
      totalQuantity: null,
      unavailableQuantity: null,
      status: 'ACTIVE',
      category: { id: categoryId, name: 'Water Sports', isActive: true },
      _count: { assets: 1 },
      assets: [{ id: '61532103-f237-4b09-883f-04c20d969e27' }],
      images: [
        {
          id: '206526f0-c03f-41f9-b279-2732f97d1666',
          secureUrl: 'https://res.cloudinary.com/demo/image/upload/kayak.jpg',
          width: 1600,
          height: 900,
          format: 'jpg',
          altText: 'Single kayak on the water',
          position: 0,
          isCover: true,
          providerAssetId: 'must-not-leak',
          publicId: 'must-not-leak',
        },
      ],
      createdAt: new Date('2026-08-21T08:00:00.000Z'),
      updatedAt: new Date('2026-08-21T08:00:00.000Z'),
    });

    const result = await service.getType(
      '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
    );

    expect(result.images).toEqual([
      {
        id: '206526f0-c03f-41f9-b279-2732f97d1666',
        url: 'https://res.cloudinary.com/demo/image/upload/kayak.jpg',
        width: 1600,
        height: 900,
        format: 'jpg',
        altText: 'Single kayak on the water',
        position: 0,
        isCover: true,
      },
    ]);
    expect(result.images[0]).not.toHaveProperty('providerAssetId');
    expect(result.images[0]).not.toHaveProperty('publicId');
    // Jest's generic mock call storage is `any`; only the selected order is read.
    /* eslint-disable @typescript-eslint/no-unsafe-member-access */
    const findTypeInput = database.equipmentType.findUnique.mock
      .calls[0][0] as {
      select: { images: { orderBy: unknown } };
    };
    /* eslint-enable @typescript-eslint/no-unsafe-member-access */
    expect(findTypeInput.select.images.orderBy).toEqual([
      { position: 'asc' },
      { id: 'asc' },
    ]);
  });

  it('inherits ordered equipment-type images in an asset response', async () => {
    database.equipmentAsset.findUnique.mockResolvedValue({
      id: '61532103-f237-4b09-883f-04c20d969e27',
      code: 'KAYAK-001',
      condition: 'GOOD',
      status: 'AVAILABLE',
      notes: null,
      equipmentType: {
        id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
        name: 'Single Kayak',
        trackingMode: 'INDIVIDUAL',
        status: 'ACTIVE',
        images: [
          {
            id: '206526f0-c03f-41f9-b279-2732f97d1666',
            secureUrl: 'https://res.cloudinary.com/demo/image/upload/kayak.jpg',
            width: 1600,
            height: 900,
            format: 'jpg',
            altText: null,
            position: 0,
            isCover: true,
            providerAssetId: 'must-not-leak',
            publicId: 'must-not-leak',
          },
        ],
      },
      createdAt: new Date('2026-08-21T08:00:00.000Z'),
      updatedAt: new Date('2026-08-21T08:00:00.000Z'),
    });

    const result = await service.getAsset(
      '61532103-f237-4b09-883f-04c20d969e27',
    );

    expect(result.images).toEqual([
      {
        id: '206526f0-c03f-41f9-b279-2732f97d1666',
        url: 'https://res.cloudinary.com/demo/image/upload/kayak.jpg',
        width: 1600,
        height: 900,
        format: 'jpg',
        altText: null,
        position: 0,
        isCover: true,
      },
    ]);
    expect(result.equipmentType).not.toHaveProperty('images');
    expect(result.images[0]).not.toHaveProperty('providerAssetId');
    expect(result.images[0]).not.toHaveProperty('publicId');
    // Jest's generic mock call storage is `any`; only the selected order is read.
    /* eslint-disable @typescript-eslint/no-unsafe-member-access */
    const findAssetInput = database.equipmentAsset.findUnique.mock
      .calls[0][0] as {
      select: { equipmentType: { select: { images: { orderBy: unknown } } } };
    };
    /* eslint-enable @typescript-eslint/no-unsafe-member-access */
    expect(findAssetInput.select.equipmentType.select.images.orderBy).toEqual([
      { position: 'asc' },
      { id: 'asc' },
    ]);
  });
});
