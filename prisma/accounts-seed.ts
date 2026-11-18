import { argon2id, hash } from 'argon2';
import { Prisma, UserStatus } from '../src/generated/prisma/client';
import { BootstrapEnvironment } from '../src/config/bootstrap-environment.schema';

export const DEMO_PASSWORD = 'MuniMuni-Test-2026!';

const SUPERADMIN_DEPARTMENT = 'Administration';
const SUPERADMIN_JOB_TITLE = 'System Administrator';

async function linkSuperadminStaffProfile(
  transaction: Prisma.TransactionClient,
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  },
  employeeNumber: string,
): Promise<void> {
  const linkedProfile = await transaction.staffProfile.findUnique({
    where: { userId: user.id },
    select: { id: true },
  });
  if (linkedProfile) return;

  const department = await transaction.staffDepartment.upsert({
    where: { name: SUPERADMIN_DEPARTMENT },
    update: { active: true },
    create: { name: SUPERADMIN_DEPARTMENT },
  });
  const jobTitle = await transaction.staffJobTitle.upsert({
    where: { name: SUPERADMIN_JOB_TITLE },
    update: { active: true },
    create: { name: SUPERADMIN_JOB_TITLE },
  });

  const existingProfile = await transaction.staffProfile.findUnique({
    where: { employeeNumber },
    select: { id: true, userId: true },
  });
  if (existingProfile?.userId && existingProfile.userId !== user.id) {
    throw new Error(
      `Seed staff profile ${employeeNumber} is already linked to another account`,
    );
  }
  if (existingProfile) {
    await transaction.staffProfile.update({
      where: { id: existingProfile.id },
      data: { userId: user.id },
    });
    return;
  }

  const profile = await transaction.staffProfile.create({
    data: {
      employeeNumber,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: '+639171234567',
      emergencyContactName: 'Resort Administration',
      emergencyContactPhone: '+63281234567',
      departmentId: department.id,
      jobTitleId: jobTitle.id,
      employmentType: 'REGULAR',
      startDate: new Date(),
      userId: user.id,
    },
  });
  await transaction.staffHistory.create({
    data: {
      staffId: profile.id,
      version: profile.version,
      actorId: user.id,
      reason: 'Seeded superadmin staff profile',
      snapshot: {
        employeeNumber: profile.employeeNumber,
        employmentType: profile.employmentType,
        status: profile.status,
      },
    },
  });
}

export async function seedBootstrapAccount(
  transaction: Prisma.TransactionClient,
  environment: BootstrapEnvironment,
): Promise<void> {
  const existingSuperadmin = await transaction.user.findFirst({
    where: { role: { key: 'SUPERADMIN' } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });

  if (existingSuperadmin) {
    await linkSuperadminStaffProfile(
      transaction,
      existingSuperadmin,
      'BOOTSTRAP-SUPERADMIN',
    );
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

  const user = await transaction.user.create({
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
  await linkSuperadminStaffProfile(transaction, user, 'BOOTSTRAP-SUPERADMIN');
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

  const [superadmin] = staff;
  if (!superadmin) throw new Error('Demo superadmin account was not seeded');
  await linkSuperadminStaffProfile(prisma, superadmin, 'DEMO-SUPERADMIN');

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
  await prisma.user.upsert({
    where: { email: 'suspended-manager@test.munimuni.local' },
    update: {},
    create: {
      email: 'suspended-manager@test.munimuni.local',
      passwordHash,
      firstName: 'Suspended',
      lastName: 'Manager',
      roleId: roleId('MANAGER'),
      status: UserStatus.SUSPENDED,
      mustChangePassword: false,
    },
  });

  return staff;
}
