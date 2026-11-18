import { randomUUID } from 'node:crypto';
import { Prisma } from '../src/generated/prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { HousekeepingInventoryService } from '../src/housekeeping-inventory/housekeeping-inventory.service';

const materials = [
  {
    sku: 'MOP',
    name: 'Mop',
    description: 'Reusable floor mop for housekeeping work',
    kind: 'REUSABLE' as const,
    purpose: 'WORK_SUPPLY' as const,
    unitCode: 'PIECE',
    lowStockThreshold: '2',
    openingQuantity: '8',
  },
  {
    sku: 'RUBBER GLOVES',
    name: 'Rubber Gloves',
    description: 'Disposable protective gloves for cleaning work',
    kind: 'CONSUMABLE' as const,
    purpose: 'WORK_SUPPLY' as const,
    unitCode: 'BOX',
    lowStockThreshold: '3',
    openingQuantity: '12',
  },
  {
    sku: 'BED SHEET',
    name: 'Bed Sheet',
    description: 'Reusable bed linen for accommodation units',
    kind: 'REUSABLE' as const,
    purpose: 'LINEN' as const,
    unitCode: 'PIECE',
    lowStockThreshold: '6',
    openingQuantity: '24',
  },
  {
    sku: 'PILLOWCASE',
    name: 'Pillowcase',
    description: 'Reusable pillow linen for accommodation units',
    kind: 'REUSABLE' as const,
    purpose: 'LINEN' as const,
    unitCode: 'PIECE',
    lowStockThreshold: '6',
    openingQuantity: '36',
  },
] as const;

export async function seedInventory(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
    throw new Error('Inventory seed requires development or test mode');

  const actor = await transaction.user.findFirst({
    where: { role: { key: 'SUPERADMIN' } },
    select: { id: true },
  });
  if (!actor)
    throw new Error('Inventory seed requires an existing superadmin account');

  const units = await transaction.housekeepingMaterialUnit.findMany({
    where: {
      code: {
        in: [...new Set(materials.map((material) => material.unitCode))],
      },
    },
    select: { id: true, code: true },
  });
  const unitsByCode = new Map(units.map((unit) => [unit.code, unit]));
  for (const material of materials)
    if (!unitsByCode.has(material.unitCode))
      throw new Error(
        `Missing housekeeping material unit: ${material.unitCode}`,
      );

  const inventory = new HousekeepingInventoryService(
    {} as never,
    new AuditService(transaction as never),
  );
  const seedActor = { sub: actor.id, role: 'SUPERADMIN' } as Parameters<
    typeof inventory.createMovement
  >[0];

  for (const material of materials) {
    const unit = unitsByCode.get(material.unitCode)!;
    const existing = await transaction.housekeepingMaterial.findUnique({
      where: { sku: material.sku },
      select: {
        id: true,
        kind: true,
        purpose: true,
        unitId: true,
      },
    });
    if (existing) {
      if (
        existing.kind !== material.kind ||
        existing.purpose !== material.purpose ||
        existing.unitId !== unit.id
      )
        throw new Error(
          `Inventory seed SKU conflicts with existing material: ${material.sku}`,
        );
      continue;
    }

    const created = await transaction.housekeepingMaterial.create({
      data: {
        sku: material.sku,
        name: material.name,
        description: material.description,
        kind: material.kind,
        purpose: material.purpose,
        unitId: unit.id,
        lowStockThreshold: material.lowStockThreshold,
      },
    });
    await inventory.createMovement(
      seedActor,
      {
        type: 'STOCK_IN',
        idempotencyKey: randomUUID(),
        reference: `SEED:${material.sku}`,
        reason: 'Seeded opening inventory',
        lines: [{ materialId: created.id, quantity: material.openingQuantity }],
      },
      {},
      transaction,
    );
  }
}
