import { argon2id, hash } from 'argon2';
import { Prisma, UserStatus } from '../src/generated/prisma/client';
import { BootstrapEnvironment } from '../src/config/bootstrap-environment.schema';

export const DEMO_PASSWORD = 'MuniMuni-Test-2026!';

export async function seedBootstrapAccount(
  transaction: Prisma.TransactionClient,
  environment: BootstrapEnvironment,
): Promise<void> {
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
      roleId: (
        await transaction.role.findUniqueOrThrow({
          where: { key: 'SUPERADMIN' },
        })
      ).id,
    },
  });
}

export async function seedDemoAccounts(prisma: Prisma.TransactionClient) {
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
    throw new Error('Demo accounts require development or test mode');
  const passwordHash = await hash(DEMO_PASSWORD, { type: argon2id });
  const roleRecords = await prisma.role.findMany({
    select: { id: true, key: true },
  });
  const roleId = (key: string) => {
    const role = roleRecords.find((record) => record.key === key);
    if (!role) throw new Error(`Demo seed role is missing: ${key}`);
    return role.id;
  };

  const staff = await Promise.all(
    [
      ['superadmin@test.munimuni.local', 'Demo', 'Superadmin', 'SUPERADMIN'],
      ['admin@test.munimuni.local', 'Demo', 'Admin', 'ADMIN'],
      ['manager@test.munimuni.local', 'Demo', 'Manager', 'MANAGER'],
      ['frontdesk@test.munimuni.local', 'Demo', 'Front Desk', 'FRONT_DESK'],
      [
        'housekeeping@test.munimuni.local',
        'Demo',
        'Housekeeping',
        'HOUSEKEEPING',
      ],
    ].map(([email, firstName, lastName, role]) =>
      prisma.user.upsert({
        where: { email },
        update: {},
        create: {
          email,
          passwordHash,
          firstName,
          lastName,
          roleId: roleId(role),
          mustChangePassword: false,
        },
      }),
    ),
  );

  await prisma.user.upsert({
    where: { email: 'suspended@test.munimuni.local' },
    update: {},
    create: {
      email: 'suspended@test.munimuni.local',
      passwordHash,
      firstName: 'Suspended',
      lastName: 'Staff',
      roleId: roleId('FRONT_DESK'),
      status: UserStatus.SUSPENDED,
      mustChangePassword: false,
    },
  });

  return staff;
}
