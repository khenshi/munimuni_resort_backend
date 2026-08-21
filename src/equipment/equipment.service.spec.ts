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
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new EquipmentService(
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
    expect(result.stock).toEqual({ total: 0, unavailable: 0, available: 0 });
    // Jest's generic mock call storage is `any`; the service input shape is asserted here.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
    const createInput = database.equipmentType.create.mock.calls[0][0] as {
      data: { totalQuantity: number; unavailableQuantity: number };
    };
    expect(createInput.data.totalQuantity).toBe(0);
    expect(createInput.data.unavailableQuantity).toBe(0);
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
});
