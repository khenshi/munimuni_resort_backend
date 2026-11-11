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
const resourceId = 'e6734efe-802d-4c48-85cc-b8ee524c23c4';

describe('EquipmentService', () => {
  const database = {
    equipmentRental: { findMany: jest.fn().mockResolvedValue([]) },
    equipmentRentalAssetOccupancy: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    equipmentRentalAssetAssignment: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    equipmentType: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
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
    database.equipmentType.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => ({
        id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
        ...data,
        description: null,
        capacity: null,
        rentalPrice: new Prisma.Decimal(data.rentalPrice as string),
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
        name: 'Life Vest',
        trackingMode: 'QUANTITY',
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
      },
      context,
    );

    expect(result.status).toBe('INACTIVE');
    expect(result).not.toHaveProperty('category');
    expect(result).not.toHaveProperty('categoryId');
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

  it('stores initial quantity stock when creating a quantity-tracked type', async () => {
    database.equipmentType.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => ({
        id: resourceId,
        ...data,
        description: null,
        capacity: null,
        rentalIntervalMinutes: null,
        rentals: [],
        rentalPrice: new Prisma.Decimal(data.rentalPrice as string),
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
        name: 'Life Vest',
        trackingMode: 'QUANTITY',
        rentalPrice: '50.00',
        pricingMode: 'PER_USE',
        initialStock: { totalQuantity: 10, unavailableQuantity: 2 },
      },
      context,
    );

    expect(result.stock).toEqual({
      total: 10,
      unavailable: 2,
      rented: 0,
      available: 8,
    });
    // Jest's generic mock call storage is `any`; only the create payload is read.
    /* eslint-disable @typescript-eslint/no-unsafe-member-access */
    const createInput = database.equipmentType.create.mock.calls[0][0] as {
      data: {
        initialStock?: unknown;
        assetGeneration?: unknown;
        totalQuantity: number;
        unavailableQuantity: number;
      };
    };
    /* eslint-enable @typescript-eslint/no-unsafe-member-access */
    expect(createInput.data).not.toHaveProperty('initialStock');
    expect(createInput.data).not.toHaveProperty('assetGeneration');
    expect(createInput.data.totalQuantity).toBe(10);
    expect(createInput.data.unavailableQuantity).toBe(2);
  });

  it('generates individual assets while creating an individual type', async () => {
    const type = {
      id: resourceId,
      name: 'Kayak',
      description: null,
      trackingMode: 'INDIVIDUAL',
      capacity: 1,
      rentalIntervalMinutes: null,
      rentalPrice: new Prisma.Decimal('350.00'),
      pricingMode: 'PER_HOUR',
      totalQuantity: null,
      unavailableQuantity: null,
      status: 'INACTIVE',
      rentals: [],
      _count: { assets: 2 },
      assets: [{ id: 'asset-1' }, { id: 'asset-2' }],
      images: [],
      createdAt: new Date('2026-08-21T08:00:00.000Z'),
      updatedAt: new Date('2026-08-21T08:00:00.000Z'),
    };
    database.equipmentType.create.mockResolvedValue({
      ...type,
      _count: { assets: 0 },
      assets: [],
    });
    database.equipmentType.findUnique.mockResolvedValue(type);
    database.equipmentType.findUniqueOrThrow.mockResolvedValue(type);
    database.equipmentAsset.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => ({
        id: `asset-${data.code === 'KAYAK-01' ? '1' : '2'}`,
        ...data,
        notes: null,
        equipmentType: {
          id: resourceId,
          name: 'Kayak',
          trackingMode: 'INDIVIDUAL',
          status: 'INACTIVE',
          images: [],
        },
        createdAt: new Date('2026-08-21T08:00:00.000Z'),
        updatedAt: new Date('2026-08-21T08:00:00.000Z'),
      }),
    );

    const result = await service.createType(
      actor,
      {
        name: 'Kayak',
        trackingMode: 'INDIVIDUAL',
        rentalPrice: '350.00',
        pricingMode: 'PER_HOUR',
        assetGeneration: { count: 2, codePrefix: 'KAYAK' },
      },
      context,
    );

    expect(result.generatedAssets).toEqual([
      {
        id: 'asset-1',
        code: 'KAYAK-01',
        condition: 'GOOD',
        status: 'AVAILABLE',
      },
      {
        id: 'asset-2',
        code: 'KAYAK-02',
        condition: 'GOOD',
        status: 'AVAILABLE',
      },
    ]);
    expect(result.stock).toEqual({
      total: 2,
      unavailable: 0,
      rented: 0,
      available: 2,
    });
    expect(database.equipmentAsset.create).toHaveBeenCalledTimes(2);
  });

  it('merges interval edits against the saved rate and rejects missing minutes', async () => {
    const record = {
      id: resourceId,
      name: 'Kayak',
      description: null,
      trackingMode: 'INDIVIDUAL',
      capacity: 1,
      rentalPrice: new Prisma.Decimal('50.00'),
      pricingMode: 'PER_INTERVAL',
      rentalIntervalMinutes: 3,
      totalQuantity: null,
      unavailableQuantity: null,
      status: 'INACTIVE',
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
        resourceId,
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
    database.equipmentType.update.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => ({
        ...record,
        ...data,
        rentalPrice: new Prisma.Decimal(data.rentalPrice as string),
      }),
    );
    await expect(
      service.updateType(
        actor,
        resourceId,
        { pricingMode: 'PER_HOUR' },
        context,
      ),
    ).resolves.toMatchObject({
      pricingMode: 'PER_HOUR',
      rentalIntervalMinutes: null,
      rentalPrice: '50.00',
    });
    await expect(
      service.updateType(
        actor,
        resourceId,
        { pricingMode: 'PER_HOUR', rentalIntervalMinutes: 10 },
        context,
      ),
    ).rejects.toThrow('Minutes require interval pricing');
    await expect(
      service.updateType(
        actor,
        resourceId,
        { rentalIntervalMinutes: null },
        context,
      ),
    ).rejects.toThrow('Interval pricing requires minutes');
    await expect(
      service.updateType(actor, resourceId, { rentalPrice: '0.00' }, context),
    ).rejects.toThrow('Price must be greater than zero');
    await expect(
      service.updateType(actor, resourceId, { status: 'INACTIVE' }, context),
    ).resolves.toMatchObject({
      status: 'INACTIVE',
      rentalPrice: '50.00',
      pricingMode: 'PER_INTERVAL',
      rentalIntervalMinutes: 3,
    });
    database.equipmentType.findUnique.mockResolvedValue({
      ...record,
      pricingMode: 'PER_HOUR',
      rentalIntervalMinutes: null,
    });
    await expect(
      service.updateType(
        actor,
        resourceId,
        { pricingMode: 'PER_INTERVAL' },
        context,
      ),
    ).rejects.toThrow('Interval pricing requires minutes');
  });

  it('prevents stock reductions below outstanding rented quantity and reports rented stock separately', async () => {
    const record = {
      id: resourceId,
      name: 'Vests',
      description: null,
      trackingMode: 'QUANTITY',
      capacity: null,
      rentalPrice: new Prisma.Decimal('50'),
      rentalIntervalMinutes: null,
      pricingMode: 'PER_USE',
      totalQuantity: 10,
      unavailableQuantity: 2,
      status: 'ACTIVE',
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
        resourceId,
        { totalQuantity: 5, unavailableQuantity: 2 },
        context,
      ),
    ).rejects.toThrow('lower than outstanding');
    expect(database.equipmentType.update).not.toHaveBeenCalled();
    expect((await service.getType(resourceId)).stock).toEqual({
      total: 10,
      unavailable: 2,
      rented: 4,
      available: 4,
    });
    await expect(
      service.updateType(actor, resourceId, { status: 'INACTIVE' }, context),
    ).rejects.toThrow('Return outstanding');
  });
  it('prevents maintenance/type/identity edits to a physically rented asset', async () => {
    database.equipmentAsset.findUnique.mockResolvedValue({
      id: resourceId,
      status: 'AVAILABLE',
      condition: 'GOOD',
      equipmentType: { id: resourceId, status: 'ACTIVE' },
    });
    database.equipmentRentalAssetOccupancy.findUnique.mockResolvedValue({
      rentalId: resourceId,
    });
    await expect(
      service.updateAsset(
        actor,
        resourceId,
        { status: 'MAINTENANCE' },
        context,
      ),
    ).rejects.toThrow('Return rented');
    expect(database.equipmentAsset.update).not.toHaveBeenCalled();
  });
  it('allows an asset edit that keeps its existing code', async () => {
    const record = {
      id: resourceId,
      code: 'KAYAK-001',
      condition: 'GOOD',
      status: 'AVAILABLE',
      notes: null,
      equipmentType: {
        id: resourceId,
        name: 'Single Kayak',
        trackingMode: 'INDIVIDUAL',
        status: 'ACTIVE',
        images: [],
      },
      createdAt: new Date('2026-08-21T08:00:00.000Z'),
      updatedAt: new Date('2026-08-21T08:00:00.000Z'),
    };
    database.equipmentAsset.findUnique.mockResolvedValue(record);
    database.equipmentAsset.update.mockResolvedValue({
      ...record,
      notes: 'Near the launch dock',
    });

    await expect(
      service.updateAsset(
        actor,
        resourceId,
        { code: 'KAYAK-001', notes: 'Near the launch dock' },
        context,
      ),
    ).resolves.toMatchObject({
      code: 'KAYAK-001',
      notes: 'Near the launch dock',
    });
  });
  it('only labels a code uniqueness conflict as a duplicate code', async () => {
    const record = {
      id: resourceId,
      code: 'KAYAK-001',
      condition: 'GOOD',
      status: 'AVAILABLE',
      notes: null,
      equipmentType: {
        id: resourceId,
        name: 'Single Kayak',
        trackingMode: 'INDIVIDUAL',
        status: 'ACTIVE',
        images: [],
      },
      createdAt: new Date('2026-08-21T08:00:00.000Z'),
      updatedAt: new Date('2026-08-21T08:00:00.000Z'),
    };
    database.equipmentAsset.findUnique.mockResolvedValue(record);
    database.equipmentAsset.update.mockRejectedValue({
      code: 'P2002',
      meta: { target: ['code'] },
    });

    await expect(
      service.updateAsset(actor, resourceId, { code: 'KAYAK-002' }, context),
    ).rejects.toThrow('Equipment asset code is already in use');
  });
  it('does not activate an equipment type without available stock', async () => {
    database.equipmentType.findUnique.mockResolvedValue({
      id: '6e5a64b5-7e6e-48bc-b13c-4b29a0245d52',
      name: 'Single Kayak',
      description: null,
      trackingMode: 'INDIVIDUAL',
      capacity: 1,
      rentalPrice: new Prisma.Decimal('350.00'),
      pricingMode: 'PER_HOUR',
      totalQuantity: null,
      unavailableQuantity: null,
      status: 'INACTIVE',
      _count: { assets: 0 },
      assets: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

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
      rentalPrice: new Prisma.Decimal('350.00'),
      pricingMode: 'PER_HOUR',
      totalQuantity: null,
      unavailableQuantity: null,
      status: 'ACTIVE',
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
