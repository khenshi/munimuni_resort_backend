import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { HrisService } from './hris.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  HRIS_IDS as id,
  STAFF_EXAMPLE,
  DUTY_EXAMPLE,
  ATTENDANCE_EXAMPLE,
  ROSTER_EXAMPLE,
  LEAVE_EXAMPLE,
  CORRECTION_EXAMPLE,
} from './hris.examples';
import { roles } from '../../prisma/identity-definitions';

const staff = {
  ...STAFF_EXAMPLE,
  startDate: new Date(STAFF_EXAMPLE.startDate),
  endDate: null,
  createdAt: new Date(STAFF_EXAMPLE.createdAt),
  updatedAt: new Date(STAFF_EXAMPLE.updatedAt),
  email: 'private@example.com',
  emergencyContactPhone: 'private-phone',
};
const attendance = {
  ...ATTENDANCE_EXAMPLE,
  actualStart: new Date(ATTENDANCE_EXAMPLE.actualStart),
  actualEnd: new Date(ATTENDANCE_EXAMPLE.actualEnd),
};
const duty = {
  ...DUTY_EXAMPLE,
  date: new Date(DUTY_EXAMPLE.date),
  startsAt: new Date(DUTY_EXAMPLE.startsAt),
  endsAt: new Date(DUTY_EXAMPLE.endsAt),
};
const leave = {
  ...LEAVE_EXAMPLE,
  from: new Date(LEAVE_EXAMPLE.from),
  to: new Date(LEAVE_EXAMPLE.to),
  createdAt: new Date(LEAVE_EXAMPLE.createdAt),
};
const correction = {
  ...CORRECTION_EXAMPLE,
  createdAt: new Date(CORRECTION_EXAMPLE.createdAt),
  attendance: { ...attendance, duty },
};
const roster = {
  ...ROSTER_EXAMPLE,
  weekStart: new Date(ROSTER_EXAMPLE.weekStart),
};
const hr: AccessTokenPayload = {
  sub: id.user,
  sid: id.roster,
  type: 'access',
  role: 'HR',
  permissions: [
    'staff:manage',
    'staff:read',
    'hris:read',
    'hris:schedule',
    'hris:attendance',
    'hris:approve',
    'hris:leave',
  ],
  mustChangePassword: false,
};
const manager = {
  ...hr,
  role: 'MANAGER',
  permissions: hr.permissions.filter((p) => p !== 'staff:manage'),
};
const admin = { ...hr, sub: id.otherUser, role: 'ADMIN' };
const employee = { ...hr, sub: id.otherUser, role: 'STAFF', permissions: [] };
const reason = 'Reviewed evidence';
const review = { decision: 'APPROVED' as const, reason };

function mocks() {
  const delegate = () => ({
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    upsert: jest.fn(),
    deleteMany: jest.fn(),
  });
  return {
    staffProfile: delegate(),
    staffDepartment: delegate(),
    staffJobTitle: delegate(),
    departmentManager: delegate(),
    user: delegate(),
    authSession: delegate(),
    passwordRecovery: delegate(),
    staffHistory: delegate(),
    shiftTemplate: delegate(),
    dutyRoster: delegate(),
    rosterRevision: delegate(),
    staffDuty: delegate(),
    staffAttendance: delegate(),
    attendanceRevision: delegate(),
    attendanceCorrection: delegate(),
    staffLeave: delegate(),
    hrisRequestEvent: delegate(),
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(),
  };
}

describe('HRIS workflows', () => {
  let db: ReturnType<typeof mocks>;
  let service: HrisService;
  let audit: { record: jest.Mock };
  let notifications: { schedule: jest.Mock };
  beforeEach(() => {
    db = mocks();
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    notifications = { schedule: jest.fn().mockResolvedValue(undefined) };
    db.$transaction.mockImplementation(
      (op: ((tx: typeof db) => unknown) | Promise<unknown>[]) =>
        typeof op === 'function' ? op(db) : Promise.all(op),
    );
    service = new HrisService(
      db as unknown as PrismaService,
      audit as unknown as AuditService,
      notifications as unknown as NotificationPublisherService,
    );
    db.staffProfile.findUnique.mockResolvedValue(staff);
    db.staffDepartment.findUniqueOrThrow.mockResolvedValue({
      id: id.department,
      active: true,
    });
    db.staffDepartment.findUnique.mockResolvedValue({
      id: id.department,
      active: true,
    });
    db.staffJobTitle.findUnique.mockResolvedValue({ active: true });
    db.departmentManager.findUnique.mockResolvedValue({
      departmentId: id.department,
      userId: manager.sub,
    });
    db.staffDuty.findMany.mockResolvedValue([]);
    db.staffDuty.count.mockResolvedValue(0);
    db.staffLeave.count.mockResolvedValue(0);
    db.staffLeave.findFirst.mockResolvedValue(null);
    db.staffProfile.update.mockResolvedValue({ ...staff, version: 2 });
    db.hrisRequestEvent.create.mockResolvedValue({});
  });
  it('creates a profile and history atomically without creating a user', async () => {
    db.staffProfile.create.mockResolvedValue(staff);
    await service.createStaff(hr, {
      employeeNumber: 'MM-001',
      firstName: 'Sample',
      lastName: 'Employee',
      email: 'sample.employee@example.com',
      phone: '+639171234567',
      emergencyContactName: 'Sample Emergency Contact',
      emergencyContactPhone: '+639181234567',
      departmentId: id.department,
      jobTitleId: id.title,
      employmentType: 'REGULAR',
      startDate: '2026-01-01',
    });
    expect(db.user.create).not.toHaveBeenCalled();
    expect(db.staffHistory.create).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { operation: 'STAFF_REVISION', version: 1 },
      }),
      db,
    );
    expect(db.$queryRaw).toHaveBeenCalledTimes(2);
  });
  it('hides private contacts from team managers and exposes them to the owner', async () => {
    expect(await service.getStaff(manager, id.staff)).not.toHaveProperty(
      'email',
    );
    expect(await service.me(employee)).toHaveProperty(
      'email',
      'private@example.com',
    );
  });
  it('rejects managers outside their department', async () => {
    db.departmentManager.findUnique.mockResolvedValue(null);
    await expect(service.getStaff(manager, id.staff)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
  it('rejects personnel management by a manager even if granted its permission', async () => {
    await expect(
      service.createStaff(
        { ...manager, permissions: hr.permissions },
        {} as never,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('rejects stale staff updates before writing', async () => {
    await expect(
      service.updateStaff(hr, id.staff, {
        version: 3,
        reason,
        firstName: 'New',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.staffProfile.update).not.toHaveBeenCalled();
  });
  it('does not link superadmins through HR authority', async () => {
    db.user.findUnique.mockResolvedValue({ role: { key: 'SUPERADMIN' } });
    await expect(
      service.link(hr, id.staff, { userId: id.user, version: 1, reason }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('offboards the linked account and revokes sessions in the same transaction', async () => {
    db.user.findUniqueOrThrow.mockResolvedValue({
      id: id.otherUser,
      role: { key: 'STAFF' },
      status: 'ACTIVE',
    });
    await service.employment(hr, id.staff, {
      status: 'ENDED',
      endDate: '2026-09-30',
      version: 1,
      reason,
    });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: id.otherUser },
      data: { status: 'SUSPENDED' },
    });
    expect(db.authSession.updateMany).toHaveBeenCalled();
    expect(db.passwordRecovery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: id.otherUser } }),
    );
  });
  it('protects the last active superadmin without partial writes', async () => {
    db.user.findUniqueOrThrow.mockResolvedValue({
      id: id.otherUser,
      role: { key: 'SUPERADMIN' },
      status: 'ACTIVE',
    });
    db.user.count.mockResolvedValue(1);
    await expect(
      service.employment({ ...hr, role: 'SUPERADMIN' }, id.staff, {
        status: 'ENDED',
        endDate: '2026-09-30',
        version: 1,
        reason,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.staffProfile.update).not.toHaveBeenCalled();
  });
  it('rehiring does not reactivate the user account', async () => {
    await service.employment(hr, id.staff, {
      status: 'ACTIVE',
      endDate: null,
      version: 1,
      reason,
    });
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it('requires Monday weekly rosters', async () => {
    await expect(
      service.saveRoster(manager, {
        departmentId: id.department,
        weekStart: '2026-09-29',
        version: 0,
        entries: [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects duplicate duty dates and mismatched Manila dates', async () => {
    const entry = ROSTER_EXAMPLE.draft[0] as {
      staffId: string;
      date: string;
      kind: 'SHIFT';
      startsAt: string;
      endsAt: string;
    };
    await expect(
      service.saveRoster(manager, {
        departmentId: id.department,
        weekStart: '2026-09-28',
        version: 0,
        entries: [entry, entry],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.saveRoster(manager, {
        departmentId: id.department,
        weekStart: '2026-09-28',
        version: 0,
        entries: [{ ...entry, date: '2026-09-29' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rechecks approved leave before posting publication history', async () => {
    db.dutyRoster.findUnique.mockResolvedValue(roster);
    db.staffLeave.findFirst.mockResolvedValue(leave);
    await expect(
      service.publish(manager, id.roster, { version: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.rosterRevision.create).not.toHaveBeenCalled();
  });
  it('rechecks cross-week shift overlaps before publishing', async () => {
    db.dutyRoster.findUnique.mockResolvedValue(roster);
    db.staffDuty.findFirst.mockResolvedValue(duty);
    await expect(
      service.publish(manager, id.roster, { version: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.staffDuty.upsert).not.toHaveBeenCalled();
  });
  it('does not repeat a successful publication', async () => {
    db.dutyRoster.findUnique.mockResolvedValue({
      ...roster,
      publishedVersion: 1,
    });
    await service.publish(manager, id.roster, { version: 1 });
    expect(db.staffDuty.updateMany).not.toHaveBeenCalled();
    expect(db.rosterRevision.create).not.toHaveBeenCalled();
  });
  it('requires an explicit correction for attendance-backed shift changes', async () => {
    db.dutyRoster.findUnique.mockResolvedValue({ ...roster, draft: [] });
    db.staffDuty.findMany.mockResolvedValue([{ ...duty, attendance }]);
    await expect(
      service.publish(manager, id.roster, { version: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('prevents roster corrections of the publisher’s own attendance', async () => {
    db.staffProfile.findUnique.mockResolvedValue({
      ...staff,
      userId: manager.sub,
    });
    db.dutyRoster.findUnique.mockResolvedValue({ ...roster, draft: [] });
    db.staffDuty.findMany.mockResolvedValue([{ ...duty, attendance }]);
    await expect(
      service.publish(manager, id.roster, {
        version: 1,
        correctionReason: reason,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('records net attendance with append-only history', async () => {
    db.staffDuty.findUnique.mockResolvedValue({ ...duty, attendance: null });
    db.staffAttendance.create.mockResolvedValue(attendance);
    const result = await service.recordAttendance(manager, id.duty, {
      outcome: 'PRESENT',
      actualStart: ATTENDANCE_EXAMPLE.actualStart,
      actualEnd: ATTENDANCE_EXAMPLE.actualEnd,
      breakMinutes: 60,
      reason,
    });
    expect(result.workedMinutes).toBe(475);
    expect(db.attendanceRevision.create).toHaveBeenCalled();
  });
  it('audits a stable default when attendance reason is omitted', async () => {
    db.staffDuty.findUnique.mockResolvedValue({ ...duty, attendance: null });
    db.staffAttendance.create.mockResolvedValue(attendance);
    await service.recordAttendance(manager, id.duty, {
      outcome: 'ABSENT',
      actualStart: null,
      actualEnd: null,
      breakMinutes: 0,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({
          reason: 'Attendance recorded',
        }) as unknown,
      }),
      db,
    );
  });
  it('rejects manager self-attendance', async () => {
    db.staffDuty.findUnique.mockResolvedValue({ ...duty, attendance: null });
    db.staffProfile.findUnique.mockResolvedValue({
      ...staff,
      userId: manager.sub,
    });
    await expect(
      service.recordAttendance(manager, id.duty, {
        outcome: 'PRESENT',
        actualStart: ATTENDANCE_EXAMPLE.actualStart,
        actualEnd: ATTENDANCE_EXAMPLE.actualEnd,
        breakMinutes: 60,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('requires correction requests for existing attendance', async () => {
    db.staffDuty.findUnique.mockResolvedValue({ ...duty, attendance });
    await expect(
      service.recordAttendance(manager, id.duty, {
        ...CORRECTION_EXAMPLE.proposal,
        outcome: 'PRESENT',
        reason,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('rejects attendance on a day off or a released duty', async () => {
    db.staffDuty.findUnique.mockResolvedValue({
      ...duty,
      released: true,
      attendance: null,
    });
    await expect(
      service.recordAttendance(manager, id.duty, {
        ...CORRECTION_EXAMPLE.proposal,
        outcome: 'PRESENT',
        reason,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('rejects cross-employee correction requests', async () => {
    db.staffAttendance.findUnique.mockResolvedValue({ ...attendance, duty });
    db.staffProfile.findUnique.mockResolvedValue({
      ...staff,
      id: id.department,
    });
    await expect(
      service.requestCorrection(
        employee,
        id.attendance,
        {
          version: 1,
          proposal: { ...CORRECTION_EXAMPLE.proposal, outcome: 'PRESENT' },
          reason,
        },
        true,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it('rejects stale corrections at approval time', async () => {
    db.attendanceCorrection.findUnique.mockResolvedValue({
      ...correction,
      baseVersion: 2,
    });
    await expect(
      service.reviewCorrection(manager, id.request, review),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.staffAttendance.update).not.toHaveBeenCalled();
  });
  it('rejects a second pending correction for the same attendance', async () => {
    db.staffAttendance.findUnique.mockResolvedValue({ ...attendance, duty });
    db.attendanceCorrection.findFirst.mockResolvedValue(correction);
    await expect(
      service.requestCorrection(
        employee,
        id.attendance,
        {
          version: 1,
          proposal: {
            ...CORRECTION_EXAMPLE.proposal,
            outcome: 'PRESENT' as const,
          },
          reason,
        },
        true,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('forbids approval of the employee’s own correction', async () => {
    db.attendanceCorrection.findUnique.mockResolvedValue(correction);
    await expect(
      service.reviewCorrection(
        { ...employee, permissions: hr.permissions, role: 'HR' },
        id.request,
        review,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('applies approved corrections as new revisions and preserves decisions', async () => {
    db.attendanceCorrection.findUnique.mockResolvedValue(correction);
    db.staffAttendance.update.mockResolvedValue({ ...attendance, version: 2 });
    db.attendanceCorrection.update.mockResolvedValue({
      ...correction,
      status: 'APPROVED',
      reviewedBy: manager.sub,
      reviewReason: reason,
    });
    await service.reviewCorrection(manager, id.request, review);
    expect(db.attendanceRevision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ version: 2 }) as unknown,
      }),
    );
    expect(db.hrisRequestEvent.create).toHaveBeenCalled();
  });
  it('auto-approves an admin owner correction with normal validation', async () => {
    db.staffAttendance.findUnique.mockResolvedValue({ ...attendance, duty });
    db.attendanceCorrection.findFirst.mockResolvedValue(null);
    db.attendanceCorrection.create.mockResolvedValue(correction);
    db.staffAttendance.update.mockResolvedValue({ ...attendance, version: 2 });
    db.attendanceCorrection.update.mockResolvedValue({
      ...correction,
      status: 'APPROVED',
      reviewedBy: admin.sub,
      reviewReason: null,
    });
    await service.requestCorrection(
      admin,
      id.attendance,
      {
        version: 1,
        proposal: {
          ...CORRECTION_EXAMPLE.proposal,
          outcome: 'PRESENT' as const,
        },
        reason,
      },
      true,
    );
    expect(db.staffAttendance.update).toHaveBeenCalled();
    expect(db.attendanceCorrection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'APPROVED' }) as unknown,
      }),
    );
  });
  it.each(['ADMIN', 'SUPERADMIN'] as const)(
    'auto-approves a %s delegated correction',
    async (role) => {
      const actor = { ...admin, role };
      db.staffProfile.findUnique.mockResolvedValueOnce({
        ...staff,
        userId: id.user,
      });
      db.staffAttendance.findUnique.mockResolvedValue({ ...attendance, duty });
      db.attendanceCorrection.findFirst.mockResolvedValue(null);
      db.attendanceCorrection.create.mockResolvedValue({
        ...correction,
        requestedBy: actor.sub,
      });
      db.staffAttendance.update.mockResolvedValue({
        ...attendance,
        version: 2,
      });
      db.attendanceCorrection.update.mockResolvedValue({
        ...correction,
        requestedBy: actor.sub,
        status: 'APPROVED',
        reviewedBy: actor.sub,
        reviewReason: null,
      });

      const result = await service.requestCorrection(actor, id.attendance, {
        version: 1,
        proposal: {
          ...CORRECTION_EXAMPLE.proposal,
          outcome: 'PRESENT' as const,
        },
        reason,
      });

      expect(result.status).toBe('APPROVED');
    },
  );
  it('releases published duties without client confirmation', async () => {
    db.staffLeave.findUnique.mockResolvedValue(leave);
    db.staffDuty.findMany.mockResolvedValue([{ ...duty, attendance: null }]);
    db.staffLeave.update.mockResolvedValue({
      ...leave,
      status: 'APPROVED',
      reviewedBy: manager.sub,
      reviewReason: reason,
    });
    await service.reviewLeave(manager, id.request, review);
    expect(db.staffDuty.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [id.duty] } },
      data: { released: true },
    });
  });
  it('requires recorded attendance to be corrected before leave release', async () => {
    db.staffLeave.findUnique.mockResolvedValue(leave);
    db.staffDuty.findMany.mockResolvedValue([{ ...duty, attendance }]);
    await expect(
      service.reviewLeave(manager, id.request, {
        ...review,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('approves leave and releases duties atomically', async () => {
    db.staffLeave.findUnique.mockResolvedValue(leave);
    db.staffDuty.findMany.mockResolvedValue([{ ...duty, attendance: null }]);
    db.staffLeave.update.mockResolvedValue({
      ...leave,
      status: 'APPROVED',
      reviewedBy: manager.sub,
      reviewReason: reason,
    });
    await service.reviewLeave(manager, id.request, review);
    expect(db.staffDuty.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [id.duty] } },
      data: { released: true },
    });
    expect(notifications.schedule).toHaveBeenCalledWith(
      db,
      id.request,
      1,
      [leave.staffId],
      true,
    );
    expect(db.hrisRequestEvent.create).toHaveBeenCalled();
  });
  it('rejects overlapping pending leave without a leave type lookup', async () => {
    db.staffLeave.findFirst.mockResolvedValue(leave);
    await expect(
      service.requestLeave(
        employee,
        { from: '2026-10-05', to: '2026-10-06', reason },
        true,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('requires a reason for every leave request', async () => {
    await expect(
      service.requestLeave(
        employee,
        { from: '2026-10-05', to: '2026-10-06' } as never,
        true,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('auto-approves an admin owner leave and releases duties in one flow', async () => {
    db.staffLeave.create.mockResolvedValue(leave);
    db.staffDuty.findMany.mockResolvedValue([]);
    db.staffLeave.update.mockResolvedValue({
      ...leave,
      status: 'APPROVED',
      reviewedBy: admin.sub,
      reviewReason: null,
    });
    const result = await service.requestLeave(
      admin,
      {
        from: '2026-10-05',
        to: '2026-10-06',
        reason,
      },
      true,
    );
    expect(result.status).toBe('APPROVED');
    expect(db.hrisRequestEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'APPROVED' }) as unknown,
      }),
    );
  });
  it('auto-approves a superadmin owner leave', async () => {
    const owner = { ...admin, role: 'SUPERADMIN' };
    db.staffLeave.create.mockResolvedValue(leave);
    db.staffDuty.findMany.mockResolvedValue([]);
    db.staffLeave.update.mockResolvedValue({
      ...leave,
      status: 'APPROVED',
      reviewedBy: owner.sub,
      reviewReason: null,
    });
    const result = await service.requestLeave(
      owner,
      {
        from: '2026-10-05',
        to: '2026-10-06',
        reason,
      },
      true,
    );
    expect(result.status).toBe('APPROVED');
  });
  it.each(['ADMIN', 'SUPERADMIN'] as const)(
    'auto-approves a %s delegated leave and releases duties',
    async (role) => {
      const actor = { ...admin, role };
      db.staffProfile.findUnique.mockResolvedValueOnce({
        ...staff,
        userId: id.user,
      });
      db.staffDuty.findMany.mockResolvedValue([{ ...duty, attendance: null }]);
      db.staffLeave.create.mockResolvedValue({
        ...leave,
        requestedBy: actor.sub,
      });
      db.staffLeave.update.mockResolvedValue({
        ...leave,
        requestedBy: actor.sub,
        status: 'APPROVED',
        reviewedBy: actor.sub,
        reviewReason: null,
      });

      const result = await service.requestLeave(actor, {
        staffId: id.staff,
        from: '2026-10-05',
        to: '2026-10-06',
        reason,
      });

      expect(result.status).toBe('APPROVED');
      expect(db.staffDuty.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [id.duty] } },
        data: { released: true },
      });
    },
  );
  it('does not restore duties when approved leave is cancelled', async () => {
    const approved = {
      ...leave,
      status: 'APPROVED',
    };
    const cancelled = {
      ...leave,
      status: 'CANCELLED',
      reviewedBy: manager.sub,
      reviewReason: reason,
    };
    db.staffLeave.findUnique
      .mockResolvedValueOnce(approved)
      .mockResolvedValueOnce(cancelled);
    db.staffLeave.update.mockResolvedValue(cancelled);
    await service.cancelLeave(manager, id.request, { reason });
    await service.cancelLeave(manager, id.request, { reason });
    expect(db.staffDuty.updateMany).not.toHaveBeenCalled();
    expect(db.hrisRequestEvent.create).toHaveBeenCalledTimes(1);
  });
  it('allows an admin owner to cancel their own approved leave', async () => {
    db.staffLeave.findUnique.mockResolvedValue({
      ...leave,
      status: 'APPROVED',
      requestedBy: admin.sub,
    });
    db.staffLeave.update.mockResolvedValue({
      ...leave,
      status: 'CANCELLED',
      requestedBy: admin.sub,
      reviewedBy: admin.sub,
      reviewReason: reason,
    });
    await service.cancelLeave(admin, id.request, { reason });
    expect(db.staffLeave.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CANCELLED' }) as unknown,
      }),
    );
  });
  it('allows a superadmin to cancel an approved leave it requested for another staff member', async () => {
    const superadmin = { ...hr, role: 'SUPERADMIN' };
    const approved = {
      ...leave,
      status: 'APPROVED',
      requestedBy: superadmin.sub,
    };
    const cancelled = {
      ...approved,
      status: 'CANCELLED',
      reviewedBy: superadmin.sub,
      reviewReason: reason,
    };
    db.staffLeave.findUnique.mockResolvedValue(approved);
    db.staffLeave.update.mockResolvedValue(cancelled);

    await service.cancelLeave(superadmin, id.request, { reason });

    expect(db.staffLeave.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CANCELLED' }) as unknown,
      }),
    );
  });
  it('employees may withdraw pending leave but not approved leave', async () => {
    db.staffLeave.findUnique.mockResolvedValue({
      ...leave,
      status: 'APPROVED',
    });
    await expect(
      service.cancelLeave(employee, id.request, { reason }, true),
    ).rejects.toBeInstanceOf(ConflictException);
    db.staffLeave.findUnique.mockResolvedValue(leave);
    db.staffLeave.update.mockResolvedValue({
      ...leave,
      status: 'WITHDRAWN',
      reviewedBy: employee.sub,
      reviewReason: reason,
    });
    await service.cancelLeave(employee, id.request, { reason }, true);
    expect(db.hrisRequestEvent.create).toHaveBeenCalled();
  });
  it('self-service ignores staff filters and always selects the owner', async () => {
    db.staffDuty.findMany.mockResolvedValue([]);
    await service.duties(
      employee,
      { from: '2026-09-28', to: '2026-10-01', staffId: id.department },
      true,
    );
    expect(db.staffDuty.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ staffId: id.staff }) as unknown,
      }),
    );
  });
  it('summarizes pending attendance without generating absence for days off', async () => {
    db.staffDuty.findMany.mockResolvedValue([
      { ...duty, attendance: null },
      { ...duty, id: id.department, kind: 'DAY_OFF', attendance: null },
      { ...duty, id: id.title, released: true, attendance },
    ]);
    db.staffLeave.findMany.mockResolvedValue([]);
    expect(
      await service.summary(
        employee,
        { from: '2026-09-28', to: '2026-10-01' },
        true,
      ),
    ).toEqual({
      scheduled: 1,
      pending: 1,
      incomplete: 0,
      present: 0,
      absent: 0,
      excused: 0,
      dayOffs: 1,
      leaveDays: 0,
      workedMinutes: 0,
      lateMinutes: 0,
      undertimeMinutes: 0,
    });
  });
  it('keeps staff self-service role free of operational grants', () => {
    expect(roles.find((r) => r.key === 'STAFF')?.permissions).toEqual([]);
    expect(roles.find((r) => r.key === 'HR')?.permissions).not.toContain(
      'users:create',
    );
  });
  it('publishes a validated draft and appends one roster revision', async () => {
    db.dutyRoster.findUnique.mockResolvedValue(roster);
    db.staffDuty.upsert.mockResolvedValue(duty);
    db.dutyRoster.update.mockResolvedValue({ ...roster, publishedVersion: 1 });
    await expect(
      service.publish(manager, id.roster, { version: 1 }),
    ).resolves.toEqual(expect.objectContaining({ publishedVersion: 1 }));
    expect(db.rosterRevision.create).toHaveBeenCalledTimes(1);
    expect(notifications.schedule).toHaveBeenCalledWith(db, id.roster, 1, [
      staff.id,
    ]);
  });
  it('allows released attendance-backed duties to be omitted from the next draft', async () => {
    db.dutyRoster.findUnique.mockResolvedValue({ ...roster, draft: [] });
    db.staffDuty.findMany.mockResolvedValue([
      {
        ...duty,
        released: true,
        attendance: { ...attendance, outcome: 'EXCUSED' },
      },
    ]);
    db.dutyRoster.update.mockResolvedValue({
      ...roster,
      draft: [],
      publishedVersion: 1,
    });
    await expect(
      service.publish(manager, id.roster, { version: 1 }),
    ).resolves.toEqual(expect.objectContaining({ publishedVersion: 1 }));
    expect(db.staffAttendance.update).not.toHaveBeenCalled();
  });
  it('allows removing an assignment for a suspended or promoted manager', async () => {
    db.user.findUnique.mockResolvedValue({
      status: 'SUSPENDED',
      role: { key: 'STAFF' },
    });
    db.departmentManager.findMany.mockResolvedValue([]);
    await expect(
      service.manager(hr, id.department, { userId: id.user, assigned: false }),
    ).resolves.toEqual([]);
    expect(db.departmentManager.deleteMany).toHaveBeenCalled();
  });
  it('returns prior decisions safely on an exact approval retry', async () => {
    db.staffLeave.findUnique.mockResolvedValue({
      ...leave,
      status: 'APPROVED',
      reviewedBy: manager.sub,
      reviewReason: reason,
    });
    await service.reviewLeave(manager, id.request, review);
    expect(db.staffLeave.update).not.toHaveBeenCalled();
    expect(db.hrisRequestEvent.create).not.toHaveBeenCalled();
  });
  it('keeps draft edits and repeated publication silent', async () => {
    db.dutyRoster.findUnique.mockResolvedValue({
      ...roster,
      publishedVersion: 1,
    });
    await service.publish(manager, id.roster, { version: 1 });
    expect(notifications.schedule).not.toHaveBeenCalled();
  });
  it('notifies employees when a previously published duty is removed', async () => {
    db.dutyRoster.findUnique.mockResolvedValue({ ...roster, draft: [] });
    db.staffDuty.findMany.mockResolvedValue([
      { ...duty, attendance: null, released: false },
    ]);
    db.dutyRoster.update.mockResolvedValue({
      ...roster,
      draft: [],
      publishedVersion: 1,
    });
    await service.publish(manager, id.roster, { version: 1 });
    expect(notifications.schedule).toHaveBeenCalledWith(db, id.roster, 1, [
      duty.staffId,
    ]);
  });
  it('does not notify unchanged employees when another roster revision is published', async () => {
    db.dutyRoster.findUnique.mockResolvedValue(roster);
    db.staffDuty.findMany.mockResolvedValue([
      { ...duty, attendance: null, released: false },
    ]);
    db.staffDuty.upsert.mockResolvedValue(duty);
    db.dutyRoster.update.mockResolvedValue({ ...roster, publishedVersion: 1 });
    await service.publish(manager, id.roster, { version: 1 });
    expect(notifications.schedule).toHaveBeenCalledWith(db, id.roster, 1, []);
  });
  it('propagates notification persistence failure through roster publication', async () => {
    db.dutyRoster.findUnique.mockResolvedValue(roster);
    db.staffDuty.upsert.mockResolvedValue(duty);
    db.dutyRoster.update.mockResolvedValue({ ...roster, publishedVersion: 1 });
    notifications.schedule.mockRejectedValueOnce(
      new Error('notification persistence failed'),
    );
    await expect(
      service.publish(manager, id.roster, { version: 1 }),
    ).rejects.toThrow('notification persistence failed');
  });
});
