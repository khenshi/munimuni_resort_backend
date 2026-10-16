import { Prisma } from '../src/generated/prisma/client';
import { permissions, roles } from './identity-definitions';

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
