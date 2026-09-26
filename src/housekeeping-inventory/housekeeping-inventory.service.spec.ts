import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { HousekeepingInventoryService } from './housekeeping-inventory.service';

const materialId = '0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b';
const movementId = '5bc0f1e7-81d4-4c8f-8c39-91cbdc6e7e8b';
const taskId = 'a6b4b1c3-1ebf-4f5f-9d4c-018d6dcfef6a';
const actorId = 'a2b8f1e0-0d11-4d07-9fd5-1bf2c8ce4c14';
const actor = { sub: actorId, role: 'HOUSEKEEPING' } as never;

function material(onHand = '0', status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') {
  const now = new Date('2026-09-26T08:00:00.000Z');
  return {
    id: materialId,
    sku: 'DET-LIQUID-01',
    name: 'Neutral detergent',
    description: null,
    kind: 'CONSUMABLE',
    unitOfMeasure: 'LITER',
    lowStockThreshold: new Prisma.Decimal('5.000'),
    onHandQuantity: new Prisma.Decimal(onHand),
    status,
    createdAt: now,
    updatedAt: now,
  };
}

function movement(
  before = '0',
  after = '10',
  type: 'STOCK_IN' | 'RETURN_TO_STOCK' = 'STOCK_IN',
) {
  const now = new Date('2026-09-26T08:00:00.000Z');
  return {
    id: movementId,
    type,
    housekeepingTaskId: null,
    sourceMovementId: null,
    reference: null,
    reason: null,
    createdBy: {
      id: actorId,
      firstName: 'House',
      lastName: 'Keeper',
      role: { key: 'HOUSEKEEPING' },
    },
    lines: [
      {
        id: '8b05a4cc-2d9c-4f3f-9f73-4d1e42a0ac8e',
        quantity: new Prisma.Decimal('10'),
        beforeQuantity: new Prisma.Decimal(before),
        afterQuantity: new Prisma.Decimal(after),
        material: {
          id: materialId,
          sku: 'DET-LIQUID-01',
          name: 'Neutral detergent',
          kind: 'CONSUMABLE',
          unitOfMeasure: 'LITER',
        },
      },
    ],
    createdAt: now,
  };
}

describe('HousekeepingInventoryService', () => {
  const db = {
    housekeepingMaterial: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    housekeepingMaterialMovement: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
    },
    housekeepingMaterialMovementLine: { findMany: jest.fn() },
    housekeepingTask: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new HousekeepingInventoryService(db as never, audit as never);

  beforeEach(() => {
    jest.clearAllMocks();
    db.$transaction.mockImplementation((callback: (tx: typeof db) => unknown) =>
      callback(db),
    );
    db.$queryRaw.mockResolvedValue([]);
    db.housekeepingTask.findUnique.mockResolvedValue({ id: taskId });
  });

  it('creates zero-stock materials and exposes derived stock state', async () => {
    db.housekeepingMaterial.create.mockResolvedValue(material());

    const result = await service.createMaterial(
      actor,
      {
        sku: 'DET-LIQUID-01',
        name: 'Neutral detergent',
        kind: 'CONSUMABLE',
        unitOfMeasure: 'LITER',
        lowStockThreshold: '5.000',
      },
      {},
    );

    expect(result.onHandQuantity).toBe('0');
    expect(result.stockState).toBe('OUT_OF_STOCK');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'HOUSEKEEPING_MATERIAL_CREATED' }),
      db,
    );
  });

  it('posts a batch issue against available stock and preserves before/after quantities', async () => {
    db.housekeepingMaterialMovement.findUnique.mockResolvedValue(null);
    db.housekeepingMaterial.findMany.mockResolvedValue([material('10')]);
    db.housekeepingMaterialMovement.create.mockResolvedValue(
      movement('10', '8.5'),
    );

    const result = await service.createMovement(
      actor,
      {
        type: 'ISSUE',
        idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1283',
        housekeepingTaskId: taskId,
        lines: [{ materialId, quantity: '1.500' }],
      },
      {},
    );

    expect(result.lines[0]).toMatchObject({
      quantity: '10',
      beforeQuantity: '10',
      afterQuantity: '8.5',
    });
    expect(db.housekeepingMaterial.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { onHandQuantity: new Prisma.Decimal('8.5') },
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'HOUSEKEEPING_MATERIAL_MOVEMENT_POSTED',
      }),
      db,
    );
  });

  it('rejects issues that would make stock negative', async () => {
    db.housekeepingMaterialMovement.findUnique.mockResolvedValue(null);
    db.housekeepingMaterial.findMany.mockResolvedValue([material('1')]);

    await expect(
      service.createMovement(
        actor,
        {
          type: 'ISSUE',
          idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1284',
          lines: [{ materialId, quantity: '1.001' }],
        },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.housekeepingMaterialMovement.create).not.toHaveBeenCalled();
  });

  it('allows an unused consumable remainder to return only once against its issue', async () => {
    db.housekeepingMaterialMovement.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: movementId, type: 'ISSUE' });
    db.housekeepingMaterial.findMany.mockResolvedValue([material('8.5')]);
    db.housekeepingMaterialMovementLine.findMany
      .mockResolvedValueOnce([
        { materialId, quantity: new Prisma.Decimal('1.5') },
      ])
      .mockResolvedValueOnce([]);
    db.housekeepingMaterialMovement.create.mockResolvedValue(
      movement('8.5', '9.25', 'RETURN_TO_STOCK'),
    );

    const result = await service.createMovement(
      actor,
      {
        type: 'RETURN_TO_STOCK',
        idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1285',
        sourceMovementId: movementId,
        lines: [{ materialId, quantity: '0.750' }],
      },
      {},
    );

    expect(result.type).toBe('RETURN_TO_STOCK');
    expect(db.housekeepingMaterialMovement.create).toHaveBeenCalled();
  });

  it('returns the original movement for an exact idempotent retry', async () => {
    const original = movement();
    const fingerprint = service['fingerprint'](actor, {
      type: 'STOCK_IN',
      idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1286',
      lines: [{ materialId, quantity: '10' }],
    } as never);
    db.housekeepingMaterialMovement.findUnique.mockResolvedValue({
      id: movementId,
      idempotencyFingerprint: fingerprint,
    });
    db.housekeepingMaterialMovement.findUniqueOrThrow.mockResolvedValue(
      original,
    );

    const result = await service.createMovement(
      actor,
      {
        type: 'STOCK_IN',
        idempotencyKey: '8d72a85c-c221-4c37-9b94-bc27fd9f1286',
        lines: [{ materialId, quantity: '10' }],
      },
      {},
    );

    expect(result.id).toBe(movementId);
    expect(db.housekeepingMaterialMovement.create).not.toHaveBeenCalled();
  });

  it('does not deactivate a material while balance remains', async () => {
    db.housekeepingMaterial.findUnique.mockResolvedValue(material('1'));
    await expect(
      service.updateMaterial(actor, materialId, { status: 'INACTIVE' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
