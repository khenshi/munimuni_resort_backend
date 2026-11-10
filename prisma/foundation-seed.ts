import { Prisma } from '../src/generated/prisma/client';
import { permissions, roles } from './identity-definitions';

const housekeepingMaterialUnits = [
  { code: 'PIECE', symbol: 'pc' },
  { code: 'PAIR', symbol: 'pr' },
  { code: 'SET', symbol: 'set' },
  { code: 'BOX', symbol: 'box' },
  { code: 'PACK', symbol: 'pk' },
  { code: 'BAG', symbol: 'bag' },
  { code: 'ROLL', symbol: 'roll' },
  { code: 'BOTTLE', symbol: 'btl' },
  { code: 'LITER', symbol: 'L' },
  { code: 'KILOGRAM', symbol: 'kg' },
] as const;

const housekeepingTaskTypes = [
  {
    code: 'POST_CHECKOUT',
    name: 'Post-Checkout Cleaning',
    description: 'Turnover cleaning created after a guest checks out',
    defaultPriority: 'NORMAL' as const,
    includeRoomMaterials: true,
    isSystem: true,
  },
  {
    code: 'ROUTINE_CLEANING',
    name: 'Routine Cleaning',
    description: 'Standard scheduled room cleaning',
    defaultPriority: 'NORMAL' as const,
    includeRoomMaterials: true,
    isSystem: true,
  },
  {
    code: 'DEEP_CLEANING',
    name: 'Deep Cleaning',
    description: 'Extended cleaning that requires additional work',
    defaultPriority: 'HIGH' as const,
    includeRoomMaterials: true,
    isSystem: true,
  },
  {
    code: 'GENERAL',
    name: 'General Housekeeping',
    description: 'Other housekeeping work',
    defaultPriority: 'NORMAL' as const,
    includeRoomMaterials: false,
    isSystem: true,
  },
] as const;

export async function seedFoundation(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  const permissionIds = new Map<string, string>();

  for (const permission of permissions) {
    const record = await transaction.permission.upsert({
      where: { key: permission.key },
      update: { description: permission.description },
      create: permission,
    });
    permissionIds.set(record.key, record.id);
  }

  for (const role of roles) {
    const record = await transaction.role.upsert({
      where: { key: role.key },
      update: {
        name: role.name,
        description: role.description,
        isSystem: true,
      },
      create: {
        key: role.key,
        name: role.name,
        description: role.description,
        isSystem: true,
      },
    });
    await transaction.rolePermission.createMany({
      data: role.permissions.map((permissionKey) => ({
        roleId: record.id,
        permissionId: getRequiredMapValue(permissionIds, permissionKey),
      })),
      skipDuplicates: true,
    });
  }

  await transaction.resortSetting.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, checkoutHoldMinutes: 10 },
  });

  for (const type of [
    'STOCKROOM',
    'LAUNDRY',
    'MAINTENANCE',
    'GENERAL_USE',
  ] as const) {
    await transaction.housekeepingInventoryLocation.upsert({
      where: { key: type },
      create: {
        key: type,
        type,
        name: {
          STOCKROOM: 'Stockroom',
          LAUNDRY: 'Laundry',
          MAINTENANCE: 'Maintenance',
          GENERAL_USE: 'General use',
        }[type],
      },
      update: {},
    });
  }
  const rooms = await transaction.accommodationUnit.findMany({
    select: { id: true, name: true },
  });
  for (const room of rooms)
    await transaction.housekeepingInventoryLocation.upsert({
      where: { key: `ROOM:${room.id}` },
      create: {
        key: `ROOM:${room.id}`,
        type: 'ROOM',
        name: room.name,
        accommodationUnitId: room.id,
      },
      update: { name: room.name },
    });

  for (const unit of housekeepingMaterialUnits) {
    await transaction.housekeepingMaterialUnit.upsert({
      where: { code: unit.code },
      update: {
        symbol: unit.symbol,
        isActive: true,
      },
      create: unit,
    });
  }

  for (const taskType of housekeepingTaskTypes) {
    await transaction.housekeepingTaskType.upsert({
      where: { code: taskType.code },
      update: {
        name: taskType.name,
        description: taskType.description,
        defaultPriority: taskType.defaultPriority,
        includeRoomMaterials: taskType.includeRoomMaterials,
        isActive: true,
        isSystem: taskType.isSystem,
      },
      create: taskType,
    });
  }
}
function getRequiredMapValue(
  values: ReadonlyMap<string, string>,
  key: string,
): string {
  const value = values.get(key);

  if (!value) {
    throw new Error(`Required seed value was not created: ${key}`);
  }

  return value;
}
