import 'dotenv/config';
import { PrismaNeon } from '@prisma/adapter-neon';
import { argon2id, hash } from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client';
import { validateBootstrapEnvironment } from '../src/config/bootstrap-environment.schema';
import { permissions, roles } from './seed-data';
import { seedDemoData } from './demo-seed';

const environment = validateBootstrapEnvironment(process.env);
const adapter = new PrismaNeon({ connectionString: environment.DIRECT_URL });
const prisma = new PrismaClient({ adapter });

async function seedIdentityData(): Promise<void> {
  await prisma.$transaction(async (transaction) => {
    const permissionIds = new Map<string, string>();

    for (const permission of permissions) {
      const record = await transaction.permission.upsert({
        where: { key: permission.key },
        update: { description: permission.description },
        create: permission,
      });
      permissionIds.set(record.key, record.id);
    }

    const roleIds = new Map<string, string>();

    for (const role of roles) {
      const existingRole = await transaction.role.findUnique({
        where: { key: role.key },
        select: { id: true },
      });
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
      roleIds.set(record.key, record.id);

      if (!existingRole || role.key === 'SUPERADMIN') {
        await transaction.rolePermission.createMany({
          data: role.permissions.map((permissionKey) => ({
            roleId: record.id,
            permissionId: getRequiredMapValue(permissionIds, permissionKey),
          })),
          skipDuplicates: true,
        });
      }
    }

    const existingSuperadmin = await transaction.user.findFirst({
      where: { role: { key: 'SUPERADMIN' } },
      select: { id: true },
    });

    if (existingSuperadmin) {
      return;
    }

    const conflictingUser = await transaction.user.findUnique({
      where: { email: environment.BOOTSTRAP_ADMIN_EMAIL },
      select: { id: true },
    });

    if (conflictingUser) {
      throw new Error(
        'The bootstrap email already belongs to a non-superadmin account',
      );
    }

    const passwordHash = await hash(environment.BOOTSTRAP_ADMIN_PASSWORD, {
      type: argon2id,
    });

    await transaction.user.create({
      data: {
        email: environment.BOOTSTRAP_ADMIN_EMAIL,
        passwordHash,
        firstName: environment.BOOTSTRAP_ADMIN_FIRST_NAME,
        lastName: environment.BOOTSTRAP_ADMIN_LAST_NAME,
        mustChangePassword: true,
        roleId: getRequiredMapValue(roleIds, 'SUPERADMIN'),
      },
    });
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

seedIdentityData()
  .then(() => seedDemoData(prisma))
  .then(async () => {
    await prisma.$disconnect();
    process.stdout.write('Identity and demo seed completed successfully.\n');
  })
  .catch(async (error: unknown) => {
    await prisma.$disconnect();
    process.stderr.write(
      error instanceof Error ? `${error.message}\n` : 'Identity seed failed.\n',
    );
    process.exitCode = 1;
  });
