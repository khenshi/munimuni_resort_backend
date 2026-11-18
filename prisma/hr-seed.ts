import { hash, argon2id } from 'argon2';
import { Prisma } from '../src/generated/prisma/client';
import { DEMO_PASSWORD } from './accounts-seed';

const startDate = new Date('2026-01-01T00:00:00.000Z');

const departments = [
  { name: 'Housekeeping', housekeepingEnabled: true },
  { name: 'Front Desk', housekeepingEnabled: false },
  { name: 'Administration', housekeepingEnabled: false },
] as const;

const jobTitles = [
  'Housekeeper',
  'Housekeeping Manager',
  'Front Desk Associate',
  'Front Desk Manager',
  'Administrative Staff',
  'Administration Manager',
] as const;

const regularStaff = [
  {
    employeeNumber: 'HR-HK-001',
    firstName: 'Ana',
    lastName: 'Cruz',
    email: 'hr-housekeeping-01@test.munimuni.local',
    phone: '+639171000001',
    emergencyContactName: 'Maria Cruz',
    emergencyContactPhone: '+639181000001',
    department: 'Housekeeping',
    jobTitle: 'Housekeeper',
  },
  {
    employeeNumber: 'HR-HK-002',
    firstName: 'Ben',
    lastName: 'Santos',
    email: 'hr-housekeeping-02@test.munimuni.local',
    phone: '+639171000002',
    emergencyContactName: 'Liza Santos',
    emergencyContactPhone: '+639181000002',
    department: 'Housekeeping',
    jobTitle: 'Housekeeper',
  },
  {
    employeeNumber: 'HR-HK-003',
    firstName: 'Carla',
    lastName: 'Reyes',
    email: 'hr-housekeeping-03@test.munimuni.local',
    phone: '+639171000003',
    emergencyContactName: 'Ramon Reyes',
    emergencyContactPhone: '+639181000003',
    department: 'Housekeeping',
    jobTitle: 'Housekeeper',
  },
  {
    employeeNumber: 'HR-FD-001',
    firstName: 'Ethan',
    lastName: 'Garcia',
    email: 'hr-frontdesk-01@test.munimuni.local',
    phone: '+639171000004',
    emergencyContactName: 'Nora Garcia',
    emergencyContactPhone: '+639181000004',
    department: 'Front Desk',
    jobTitle: 'Front Desk Associate',
  },
  {
    employeeNumber: 'HR-FD-002',
    firstName: 'Faye',
    lastName: 'Mendoza',
    email: 'hr-frontdesk-02@test.munimuni.local',
    phone: '+639171000005',
    emergencyContactName: 'Oscar Mendoza',
    emergencyContactPhone: '+639181000005',
    department: 'Front Desk',
    jobTitle: 'Front Desk Associate',
  },
  {
    employeeNumber: 'HR-FD-003',
    firstName: 'Gio',
    lastName: 'Navarro',
    email: 'hr-frontdesk-03@test.munimuni.local',
    phone: '+639171000006',
    emergencyContactName: 'Elena Navarro',
    emergencyContactPhone: '+639181000006',
    department: 'Front Desk',
    jobTitle: 'Front Desk Associate',
  },
  {
    employeeNumber: 'HR-ADM-001',
    firstName: 'Iris',
    lastName: 'Ramos',
    email: 'hr-administration-01@test.munimuni.local',
    phone: '+639171000007',
    emergencyContactName: 'Teresa Ramos',
    emergencyContactPhone: '+639181000007',
    department: 'Administration',
    jobTitle: 'Administrative Staff',
  },
  {
    employeeNumber: 'HR-ADM-002',
    firstName: 'Jon',
    lastName: 'Castillo',
    email: 'hr-administration-02@test.munimuni.local',
    phone: '+639171000008',
    emergencyContactName: 'Rosa Castillo',
    emergencyContactPhone: '+639181000008',
    department: 'Administration',
    jobTitle: 'Administrative Staff',
  },
  {
    employeeNumber: 'HR-ADM-003',
    firstName: 'Kara',
    lastName: 'Bautista',
    email: 'hr-administration-03@test.munimuni.local',
    phone: '+639171000009',
    emergencyContactName: 'Edgar Bautista',
    emergencyContactPhone: '+639181000009',
    department: 'Administration',
    jobTitle: 'Administrative Staff',
  },
] as const;

const managers = [
  {
    employeeNumber: 'HR-HK-MGR',
    firstName: 'Diana',
    lastName: 'Flores',
    email: 'housekeeping.manager@test.munimuni.local',
    phone: '+639171000010',
    emergencyContactName: 'Ruben Flores',
    emergencyContactPhone: '+639181000010',
    department: 'Housekeeping',
    jobTitle: 'Housekeeping Manager',
  },
  {
    employeeNumber: 'HR-FD-MGR',
    firstName: 'Hazel',
    lastName: 'Torres',
    email: 'frontdesk.manager@test.munimuni.local',
    phone: '+639171000011',
    emergencyContactName: 'Victor Torres',
    emergencyContactPhone: '+639181000011',
    department: 'Front Desk',
    jobTitle: 'Front Desk Manager',
  },
  {
    employeeNumber: 'HR-ADM-MGR',
    firstName: 'Leo',
    lastName: 'Aquino',
    email: 'administration.manager@test.munimuni.local',
    phone: '+639171000012',
    emergencyContactName: 'Mila Aquino',
    emergencyContactPhone: '+639181000012',
    department: 'Administration',
    jobTitle: 'Administration Manager',
  },
] as const;

export async function seedHumanResources(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
    throw new Error('HR seed accounts require development or test mode');

  const actor = await transaction.user.findFirst({
    where: { role: { key: 'SUPERADMIN' } },
    select: { id: true },
  });
  if (!actor)
    throw new Error('HR seed requires an existing superadmin account');

  const departmentRecords = new Map<string, { id: string }>();
  for (const department of departments) {
    const record = await transaction.staffDepartment.upsert({
      where: { name: department.name },
      update: {
        active: true,
        housekeepingEnabled: department.housekeepingEnabled,
      },
      create: {
        name: department.name,
        active: true,
        housekeepingEnabled: department.housekeepingEnabled,
      },
      select: { id: true },
    });
    departmentRecords.set(department.name, record);
  }

  const titleRecords = new Map<string, { id: string }>();
  for (const name of jobTitles) {
    const record = await transaction.staffJobTitle.upsert({
      where: { name },
      update: { active: true },
      create: { name, active: true },
      select: { id: true },
    });
    titleRecords.set(name, record);
  }

  const role = await transaction.role.findUniqueOrThrow({
    where: { key: 'MANAGER' },
    select: { id: true },
  });
  const managerPasswordHash = await hash(DEMO_PASSWORD, { type: argon2id });
  const managerUsers = new Map<string, { id: string }>();
  const managerByEmployeeNumber = new Map(
    managers.map((manager) => [manager.employeeNumber, manager]),
  );
  for (const manager of managers) {
    const existing = await transaction.user.findUnique({
      where: { email: manager.email },
      include: { role: { select: { key: true } } },
    });
    if (existing) {
      if (existing.role.key !== 'MANAGER' || existing.status !== 'ACTIVE')
        throw new Error(
          `HR seed manager account is not an active MANAGER: ${manager.email}`,
        );
      managerUsers.set(manager.email, { id: existing.id });
      continue;
    }
    const user = await transaction.user.create({
      data: {
        email: manager.email,
        passwordHash: managerPasswordHash,
        firstName: manager.firstName,
        lastName: manager.lastName,
        mustChangePassword: false,
        roleId: role.id,
      },
      select: { id: true },
    });
    managerUsers.set(manager.email, user);
  }

  for (const staff of [...regularStaff, ...managers]) {
    const department = departmentRecords.get(staff.department);
    const jobTitle = titleRecords.get(staff.jobTitle);
    if (!department || !jobTitle)
      throw new Error(
        `HR seed catalog value is missing for ${staff.employeeNumber}`,
      );

    const managerUser = managerByEmployeeNumber.has(staff.employeeNumber)
      ? managerUsers.get(staff.email)
      : undefined;
    const existing = await transaction.staffProfile.findUnique({
      where: { employeeNumber: staff.employeeNumber },
    });
    if (existing) {
      if (
        existing.departmentId !== department.id ||
        existing.jobTitleId !== jobTitle.id ||
        (managerUser && existing.userId && existing.userId !== managerUser.id)
      )
        throw new Error(
          `HR seed employee number is already used by another HR profile: ${staff.employeeNumber}`,
        );
      if (managerUser && !existing.userId)
        await transaction.staffProfile.update({
          where: { id: existing.id },
          data: { userId: managerUser.id },
        });
      continue;
    }

    const profile = await transaction.staffProfile.create({
      data: {
        employeeNumber: staff.employeeNumber,
        firstName: staff.firstName,
        lastName: staff.lastName,
        email: staff.email,
        phone: staff.phone,
        emergencyContactName: staff.emergencyContactName,
        emergencyContactPhone: staff.emergencyContactPhone,
        departmentId: department.id,
        jobTitleId: jobTitle.id,
        employmentType: 'REGULAR',
        startDate,
        userId: managerUser?.id,
      },
    });
    await transaction.staffHistory.create({
      data: {
        staffId: profile.id,
        version: profile.version,
        actorId: actor.id,
        reason: 'Seeded HR staff profile',
        snapshot: {
          employeeNumber: profile.employeeNumber,
          employmentType: profile.employmentType,
          status: profile.status,
        },
      },
    });
  }

  for (const manager of managers) {
    const department = departmentRecords.get(manager.department);
    const user = managerUsers.get(manager.email);
    if (!department || !user)
      throw new Error('HR manager seed record is incomplete');
    await transaction.departmentManager.upsert({
      where: {
        departmentId_userId: { departmentId: department.id, userId: user.id },
      },
      update: {},
      create: { departmentId: department.id, userId: user.id },
    });
  }
}
