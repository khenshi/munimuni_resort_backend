import { Prisma } from '../src/generated/prisma/client';

const departmentStaff = [
  {
    department: 'Housekeeping',
    shiftStart: '07:00',
    shiftEnd: '16:00',
    employeeNumbers: ['HR-HK-001', 'HR-HK-002', 'HR-HK-003', 'HR-HK-MGR'],
  },
  {
    department: 'Front Desk',
    shiftStart: '08:00',
    shiftEnd: '17:00',
    employeeNumbers: ['HR-FD-001', 'HR-FD-002', 'HR-FD-003', 'HR-FD-MGR'],
  },
  {
    department: 'Administration',
    shiftStart: '09:00',
    shiftEnd: '18:00',
    employeeNumbers: ['HR-ADM-001', 'HR-ADM-002', 'HR-ADM-003', 'HR-ADM-MGR'],
  },
] as const;

const leaveFixtures = [
  {
    employeeNumber: 'HR-HK-001',
    status: 'PENDING',
    dayOffset: 1,
    reason: 'Seeded leave awaiting review',
  },
  {
    employeeNumber: 'HR-FD-001',
    status: 'APPROVED',
    dayOffset: 4,
    reason: 'Seeded approved personal leave',
  },
  {
    employeeNumber: 'HR-ADM-001',
    status: 'REJECTED',
    dayOffset: 2,
    reason: 'Seeded leave request for status coverage',
  },
  {
    employeeNumber: 'HR-HK-002',
    status: 'CANCELLED',
    dayOffset: 5,
    reason: 'Seeded cancelled leave request',
  },
  {
    employeeNumber: 'HR-FD-002',
    status: 'WITHDRAWN',
    dayOffset: 3,
    reason: 'Seeded withdrawn leave request',
  },
] as const;

type LeaveStatus = (typeof leaveFixtures)[number]['status'];

const reviewedLeaveStatuses = new Set<LeaveStatus>([
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'WITHDRAWN',
]);

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function currentManilaDate(now = new Date()): string {
  return dateOnly(new Date(now.getTime() + 8 * 60 * 60 * 1000));
}

export function currentWeekStartManila(now = new Date()): string {
  const date = new Date(`${currentManilaDate(now)}T00:00:00.000Z`);
  const mondayOffset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - mondayOffset);
  return dateOnly(date);
}

function weekDate(weekStart: string, dayOffset: number): string {
  const date = new Date(`${weekStart}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return dateOnly(date);
}

function databaseDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function manilaTime(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+08:00`);
}

function rosterEntries(
  staffIds: readonly string[],
  weekStart: string,
  shiftStart: string,
  shiftEnd: string,
) {
  return staffIds.flatMap((staffId) =>
    Array.from({ length: 7 }, (_, dayOffset) => {
      const date = weekDate(weekStart, dayOffset);
      if (dayOffset >= 5) return { staffId, date, kind: 'DAY_OFF' as const };
      return {
        staffId,
        date,
        kind: 'SHIFT' as const,
        startsAt: manilaTime(date, shiftStart).toISOString(),
        endsAt: manilaTime(date, shiftEnd).toISOString(),
      };
    }),
  );
}

export async function seedCurrentWeekScheduleAndLeaves(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
    throw new Error('HR weekly seed requires development or test mode');

  const actor = await transaction.user.findFirst({
    where: { role: { key: 'SUPERADMIN' } },
    select: { id: true },
  });
  if (!actor)
    throw new Error('HR weekly seed requires an existing superadmin account');

  const staffNumbers = departmentStaff.flatMap((department) => [
    ...department.employeeNumbers,
  ]);
  const staff = await transaction.staffProfile.findMany({
    where: { employeeNumber: { in: staffNumbers } },
    select: { id: true, employeeNumber: true, departmentId: true },
  });
  const staffByNumber = new Map(
    staff.map((record) => [record.employeeNumber, record]),
  );
  const missingStaff = staffNumbers.filter(
    (number) => !staffByNumber.has(number),
  );
  if (missingStaff.length)
    throw new Error(
      `Run npm run seed:hr first; missing HR profiles: ${missingStaff.join(', ')}`,
    );

  const departmentRecords = await transaction.staffDepartment.findMany({
    where: {
      name: { in: departmentStaff.map(({ department }) => department) },
    },
    select: { id: true, name: true },
  });
  const departmentsByName = new Map(
    departmentRecords.map((record) => [record.name, record]),
  );
  const weekStart = currentWeekStartManila();
  const weekStartDate = databaseDate(weekStart);
  const weekEndDate = databaseDate(weekDate(weekStart, 6));

  for (const definition of departmentStaff) {
    const department = departmentsByName.get(definition.department);
    if (!department)
      throw new Error(`Missing HR department: ${definition.department}`);
    const records = definition.employeeNumbers.map((employeeNumber) => {
      const record = staffByNumber.get(employeeNumber);
      if (!record) throw new Error(`Missing HR profile: ${employeeNumber}`);
      if (record.departmentId !== department.id)
        throw new Error(
          `HR profile belongs to the wrong department: ${employeeNumber}`,
        );
      return record;
    });
    const entries = rosterEntries(
      records.map(({ id }) => id),
      weekStart,
      definition.shiftStart,
      definition.shiftEnd,
    );
    const existingRoster = await transaction.dutyRoster.findUnique({
      where: {
        departmentId_weekStart: {
          departmentId: department.id,
          weekStart: weekStartDate,
        },
      },
      select: { id: true },
    });
    if (existingRoster) continue;

    const existingDuties = await transaction.staffDuty.count({
      where: {
        staffId: { in: records.map(({ id }) => id) },
        date: { gte: weekStartDate, lte: weekEndDate },
      },
    });
    if (existingDuties)
      throw new Error(
        `Current-week duties already exist for ${definition.department}; refusing to overwrite them`,
      );

    const roster = await transaction.dutyRoster.create({
      data: {
        departmentId: department.id,
        weekStart: weekStartDate,
        version: 1,
        publishedVersion: 1,
        draft: asJson(entries),
      },
    });
    await transaction.staffDuty.createMany({
      data: entries.map((entry) => ({
        staffId: entry.staffId,
        rosterId: roster.id,
        date: databaseDate(entry.date),
        kind: entry.kind,
        startsAt: entry.kind === 'SHIFT' ? new Date(entry.startsAt) : null,
        endsAt: entry.kind === 'SHIFT' ? new Date(entry.endsAt) : null,
      })),
    });
    await transaction.rosterRevision.create({
      data: {
        rosterId: roster.id,
        version: 1,
        actorId: actor.id,
        snapshot: asJson(entries),
        reason: 'Seeded current-week published roster',
      },
    });
  }

  for (const fixture of leaveFixtures) {
    const staffRecord = staffByNumber.get(fixture.employeeNumber);
    if (!staffRecord)
      throw new Error(`Missing HR profile: ${fixture.employeeNumber}`);
    const from = databaseDate(weekDate(weekStart, fixture.dayOffset));
    const existing = await transaction.staffLeave.findFirst({
      where: {
        staffId: staffRecord.id,
        from,
        to: from,
        reason: fixture.reason,
      },
    });
    const leave =
      existing ??
      (await transaction.staffLeave.create({
        data: {
          staffId: staffRecord.id,
          from,
          to: from,
          reason: fixture.reason,
          requestedBy: actor.id,
          status: fixture.status,
          reviewedBy: reviewedLeaveStatuses.has(fixture.status)
            ? actor.id
            : null,
          reviewReason: reviewedLeaveStatuses.has(fixture.status)
            ? 'Seeded leave status'
            : null,
        },
      }));
    const event = await transaction.hrisRequestEvent.findFirst({
      where: { leaveId: leave.id, status: leave.status },
      select: { id: true },
    });
    if (!event)
      await transaction.hrisRequestEvent.create({
        data: {
          leaveId: leave.id,
          actorId: actor.id,
          status: leave.status,
          reason: leave.reason,
        },
      });

    if (leave.status === 'APPROVED')
      await transaction.staffDuty.updateMany({
        where: {
          staffId: leave.staffId,
          date: { gte: leave.from, lte: leave.to },
          kind: 'SHIFT',
        },
        data: { released: true },
      });
  }
}
