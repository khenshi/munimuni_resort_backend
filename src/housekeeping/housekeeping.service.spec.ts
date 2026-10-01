import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { AccessTokenPayload } from '../auth/auth.types';
import { HousekeepingService } from './housekeeping.service';

const unitId = '1c0a8b6e-1e8e-4fc9-9f44-96b0af2b7de6';
const taskId = 'a6b4b1c3-1ebf-4f5f-9d4c-018d6dcfef6a';
const actorId = 'a2b8f1e0-0d11-4d07-9fd5-1bf2c8ce4c14';
const managerId = 'c204eff1-618b-4a8a-9909-4c33c0238ba4';
const staffId = 'bf2af353-2a7a-44d2-8714-926f991c20d1';
const departmentId = '71095af5-d69a-4791-8f8d-4f1d740a8f18';
const otherDepartmentId = '5d3bd3b9-84ac-4a1b-8455-58f9cb84e83d';
const roleId = 'f47d9a60-d4f9-4ba3-91a3-3c45f1849036';

function actor(
  role: string,
  permissions: string[],
  sub = actorId,
): AccessTokenPayload {
  return {
    sub,
    sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
    type: 'access',
    role,
    permissions,
    mustChangePassword: false,
  };
}

function user(id = actorId) {
  return {
    id,
    firstName: 'House',
    lastName: 'Keeper',
    role: { key: 'HOUSEKEEPING' },
  };
}

function employee(
  id = staffId,
  userId: string | null = actorId,
  department = departmentId,
  changes: Record<string, unknown> = {},
) {
  return {
    id,
    employeeNumber: 'MM-041',
    firstName: 'House',
    lastName: 'Keeper',
    userId,
    status: 'ACTIVE',
    startDate: new Date('2020-01-01T00:00:00.000Z'),
    endDate: null,
    departmentId: department,
    department: {
      id: department,
      name: department === departmentId ? 'Housekeeping' : 'Other',
      active: true,
      housekeepingEnabled: true,
    },
    jobTitle: { id: roleId, name: 'Room Attendant' },
    ...changes,
  };
}

function task(
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' = 'PENDING',
  assigned: ReturnType<typeof employee> | null = null,
) {
  const now = new Date('2026-09-26T08:00:00.000Z');
  return {
    id: taskId,
    source: 'MANUAL',
    status,
    priority: 'NORMAL',
    notes: null,
    cancellationReason: status === 'CANCELLED' ? 'Duplicate request' : null,
    accommodationUnit: {
      id: unitId,
      code: 'DLX-01',
      name: 'Deluxe Room 1',
      status: 'ACTIVE',
      accommodationType: {
        id: 'e36f6f15-ef1a-4ec1-8f9e-0a5ce9a9b0aa',
        name: 'Deluxe Room',
      },
    },
    reservation: null,
    assignedToStaffId: assigned?.id ?? null,
    assignedToStaff: assigned,
    createdBy: user('creator'),
    startedAt: status === 'IN_PROGRESS' || status === 'COMPLETED' ? now : null,
    startedBy:
      status === 'IN_PROGRESS' || status === 'COMPLETED' ? user() : null,
    completedAt: status === 'COMPLETED' ? now : null,
    completedBy: status === 'COMPLETED' ? user() : null,
    cancelledAt: status === 'CANCELLED' ? now : null,
    cancelledBy: status === 'CANCELLED' ? user() : null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('HousekeepingService', () => {
  const db = {
    housekeepingTask: {
      findMany: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    accommodationUnit: { findUnique: jest.fn() },
    staffProfile: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    departmentManager: { findMany: jest.fn() },
    staffDuty: { findMany: jest.fn() },
    staffLeave: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new HousekeepingService(db as never, audit as never);

  beforeEach(() => {
    jest.clearAllMocks();
    db.$transaction.mockImplementation((operation: unknown) =>
      Array.isArray(operation)
        ? Promise.all(operation)
        : (operation as (tx: typeof db) => unknown)(db),
    );
    db.$queryRaw.mockResolvedValue([]);
    db.accommodationUnit.findUnique.mockResolvedValue({ id: unitId });
    db.housekeepingTask.findMany.mockResolvedValue([]);
    db.housekeepingTask.count.mockResolvedValue(0);
  });

  it('creates an unassigned manual task and records a user actor audit event', async () => {
    db.housekeepingTask.create.mockResolvedValue(task());

    const result = await service.createManual(
      actor('FRONT_DESK', ['housekeeping:create']),
      { accommodationUnitId: unitId, priority: 'HIGH', notes: 'Spill cleanup' },
      {},
    );

    expect(result.status).toBe('PENDING');
    expect(result.assignedTo).toBeNull();
    expect(result.needsReassignment).toBe(false);
    expect(db.housekeepingTask.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          source: 'MANUAL',
          priority: 'HIGH',
          createdByUserId: actorId,
        }) as unknown,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: actorId,
        action: 'HOUSEKEEPING_TASK_CREATED',
      }),
      db,
    );
  });

  it('claims, starts, and completes work for the linked eligible staff profile', async () => {
    const pending = task();
    const claimed = task('PENDING', employee());
    const started = task('IN_PROGRESS', employee());
    const completed = task('COMPLETED', employee());
    db.staffProfile.findUnique.mockResolvedValue(employee());
    db.housekeepingTask.findUnique
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce(started);
    db.housekeepingTask.update
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce(started)
      .mockResolvedValueOnce(completed);

    await service.claim(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      {},
    );
    await service.start(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      {},
    );
    const result = await service.complete(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      {},
    );

    expect(result.status).toBe('COMPLETED');
    expect(db.housekeepingTask.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: { assignedToStaffId: staffId },
      }),
    );
    expect(db.housekeepingTask.update).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({ status: 'IN_PROGRESS' }) as unknown,
      }),
    );
    const actions = (audit.record.mock.calls as unknown[][]).map(
      ([input]) => (input as { action: string }).action,
    );
    expect(actions).toEqual([
      'HOUSEKEEPING_TASK_CLAIMED',
      'HOUSEKEEPING_TASK_STARTED',
      'HOUSEKEEPING_TASK_COMPLETED',
    ]);
  });

  it('assigns eligible employees without login accounts and returns only a staff summary', async () => {
    const noLogin = employee(staffId, null);
    db.departmentManager.findMany.mockResolvedValue([{ departmentId }]);
    db.staffProfile.findUnique.mockResolvedValue(noLogin);
    db.housekeepingTask.findUnique.mockResolvedValue(task());
    db.housekeepingTask.update.mockResolvedValue(task('PENDING', noLogin));

    const result = await service.assign(
      actor('MANAGER', ['housekeeping:assign']),
      taskId,
      { assignedToStaffId: staffId },
      {},
    );

    expect(result.assignedTo).toEqual({
      id: staffId,
      employeeNumber: 'MM-041',
      firstName: 'House',
      lastName: 'Keeper',
      department: { id: departmentId, name: 'Housekeeping' },
      jobTitle: { id: roleId, name: 'Room Attendant' },
    });
    expect(result.assignedTo).not.toHaveProperty('userId');
    expect(db.housekeepingTask.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { assignedToStaffId: staffId } }),
    );
  });

  it('assigns eligible employees with linked login accounts by their staff profile ID', async () => {
    const linked = employee(staffId, actorId);
    db.departmentManager.findMany.mockResolvedValue([{ departmentId }]);
    db.staffProfile.findUnique.mockResolvedValue(linked);
    db.housekeepingTask.findUnique.mockResolvedValue(task());
    db.housekeepingTask.update.mockResolvedValue(task('PENDING', linked));

    const result = await service.assign(
      actor('MANAGER', ['housekeeping:assign'], managerId),
      taskId,
      { assignedToStaffId: staffId },
      {},
    );

    expect(result.assignedTo?.id).toBe(staffId);
    expect(db.housekeepingTask.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { assignedToStaffId: staffId } }),
    );
  });

  it('requires managers to control both departments when reassigning work', async () => {
    const existing = employee('existing-staff', null, departmentId);
    const proposed = employee('proposed-staff', null, otherDepartmentId);
    db.departmentManager.findMany.mockResolvedValue([{ departmentId }]);
    db.staffProfile.findUnique.mockResolvedValue(proposed);
    db.housekeepingTask.findUnique.mockResolvedValue(
      task('IN_PROGRESS', existing),
    );

    await expect(
      service.assign(
        actor('MANAGER', ['housekeeping:assign']),
        taskId,
        { assignedToStaffId: proposed.id },
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
  });

  it('allows an authorized manager to reassign in-progress work across managed departments', async () => {
    const oldAssignee = employee('existing-staff', null, departmentId, {
      department: {
        id: departmentId,
        name: 'Housekeeping',
        active: false,
        housekeepingEnabled: false,
      },
    });
    const proposed = employee('proposed-staff', null, otherDepartmentId);
    db.departmentManager.findMany.mockResolvedValue([
      { departmentId },
      { departmentId: otherDepartmentId },
    ]);
    db.staffProfile.findUnique.mockResolvedValue(proposed);
    db.housekeepingTask.findUnique.mockResolvedValue(
      task('IN_PROGRESS', oldAssignee),
    );
    db.housekeepingTask.update.mockResolvedValue(task('IN_PROGRESS', proposed));

    const result = await service.assign(
      actor('MANAGER', ['housekeeping:assign'], managerId),
      taskId,
      { assignedToStaffId: proposed.id },
      {},
    );

    expect(result.status).toBe('IN_PROGRESS');
    expect(result.needsReassignment).toBe(false);
    expect(result.assignedTo?.id).toBe(proposed.id);
  });

  it('lets a scoped manager record start and completion for an employee without an account', async () => {
    const noLogin = employee(staffId, null);
    const manager = actor(
      'MANAGER',
      ['housekeeping:update', 'housekeeping:assign'],
      managerId,
    );
    const started = {
      ...task('IN_PROGRESS', noLogin),
      startedBy: user(managerId),
    };
    const completed = {
      ...task('COMPLETED', noLogin),
      startedBy: user(managerId),
      completedBy: user(managerId),
    };
    db.departmentManager.findMany.mockResolvedValue([{ departmentId }]);
    db.housekeepingTask.findUnique
      .mockResolvedValueOnce(task('PENDING', noLogin))
      .mockResolvedValueOnce(started);
    db.housekeepingTask.update
      .mockResolvedValueOnce(started)
      .mockResolvedValueOnce(completed);

    await service.start(manager, taskId, {});
    await service.complete(manager, taskId, {});

    expect(db.housekeepingTask.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          startedByUserId: managerId,
        }) as unknown,
      }),
    );
    expect(db.housekeepingTask.update).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          completedByUserId: managerId,
        }) as unknown,
      }),
    );
  });

  it('allows managers to cancel unassigned work but scopes cancellation of assigned work', async () => {
    const manager = actor('MANAGER', ['housekeeping:cancel'], managerId);
    db.housekeepingTask.findUnique.mockResolvedValueOnce(task());
    db.housekeepingTask.update.mockResolvedValueOnce(task('CANCELLED'));

    await service.cancel(manager, taskId, { reason: 'Duplicate request' }, {});
    expect(db.housekeepingTask.update).toHaveBeenCalledTimes(1);

    db.housekeepingTask.findUnique.mockResolvedValueOnce(
      task('PENDING', employee('outside-team', null, otherDepartmentId)),
    );
    db.departmentManager.findMany.mockResolvedValue([{ departmentId }]);
    await expect(
      service.cancel(manager, taskId, { reason: 'Duplicate request' }, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.housekeepingTask.update).toHaveBeenCalledTimes(1);
  });

  it('blocks progress on ineligible retained assignments and marks open work for reassignment', async () => {
    const inactiveDepartment = employee(staffId, actorId, departmentId, {
      department: {
        id: departmentId,
        name: 'Housekeeping',
        active: true,
        housekeepingEnabled: false,
      },
    });
    const inProgress = task('IN_PROGRESS', inactiveDepartment);
    db.housekeepingTask.findUnique.mockResolvedValue(inProgress);
    db.housekeepingTask.findMany.mockResolvedValue([inProgress]);

    const taskResponse = await service.findOne(taskId);
    expect(taskResponse.needsReassignment).toBe(true);
    await service.list(actor('HOUSEKEEPING', ['housekeeping:read']), {
      needsReassignment: true,
      page: 1,
      limit: 20,
    });
    expect(db.housekeepingTask.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: [
            expect.objectContaining({
              status: { in: ['PENDING', 'IN_PROGRESS'] },
              assignedToStaffId: { not: null },
            }),
          ],
        }) as unknown,
      }),
    );
    await expect(
      service.start(actor('HOUSEKEEPING', ['housekeeping:update']), taskId, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.complete(
        actor('HOUSEKEEPING', ['housekeeping:update']),
        taskId,
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    db.departmentManager.findMany.mockResolvedValue([
      { departmentId: otherDepartmentId },
    ]);
    await expect(
      service.start(
        actor(
          'MANAGER',
          ['housekeeping:update', 'housekeeping:assign'],
          managerId,
        ),
        taskId,
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
  });

  it('does not allow self-claim without a linked eligible profile', async () => {
    db.housekeepingTask.findUnique.mockResolvedValue(task());
    db.staffProfile.findUnique.mockResolvedValue(null);

    await expect(
      service.claim(actor('HOUSEKEEPING', ['housekeeping:update']), taskId, {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
  });

  it('returns scoped staff counts and warning-only overnight, leave, day-off, and missing-shift data', async () => {
    const overnight = employee(staffId, null);
    const dayOff = employee('4adff0ca-33a2-4b9a-a360-a58a64c83e2e', null);
    const unscheduled = employee('fa22eb37-e8be-458a-a915-70b882f877ea', null);
    const excused = employee('ef886e4a-80a4-44b2-afba-6b1705fced40', null);
    const missingAttendance = employee(
      'fd7b7045-052d-4f74-b646-b855934df34c',
      null,
    );
    const present = employee('40161338-66eb-448e-b4ed-7e3a648ca25e', null);
    const now = Date.now();
    const shiftStart = new Date(now - 12 * 3600000);
    const shiftEnd = new Date(now + 6 * 3600000);
    db.departmentManager.findMany.mockResolvedValue([{ departmentId }]);
    db.staffProfile.findMany.mockResolvedValue([
      overnight,
      dayOff,
      unscheduled,
      excused,
      missingAttendance,
      present,
    ]);
    db.staffProfile.count.mockResolvedValue(6);
    db.housekeepingTask.groupBy.mockResolvedValue([
      { assignedToStaffId: overnight.id, _count: { _all: 2 } },
    ]);
    db.staffDuty.findMany.mockResolvedValue([
      {
        staffId: overnight.id,
        kind: 'SHIFT',
        startsAt: shiftStart,
        endsAt: shiftEnd,
        attendance: { outcome: 'ABSENT' },
      },
      {
        staffId: dayOff.id,
        kind: 'DAY_OFF',
        startsAt: null,
        endsAt: null,
        attendance: null,
      },
      {
        staffId: excused.id,
        kind: 'SHIFT',
        startsAt: new Date(now - 30 * 60000),
        endsAt: new Date(now + 2 * 3600000),
        attendance: { outcome: 'EXCUSED' },
      },
      {
        staffId: missingAttendance.id,
        kind: 'SHIFT',
        startsAt: new Date(now - 30 * 60000),
        endsAt: new Date(now + 2 * 3600000),
        attendance: null,
      },
      {
        staffId: present.id,
        kind: 'SHIFT',
        startsAt: new Date(now - 30 * 60000),
        endsAt: new Date(now + 2 * 3600000),
        attendance: { outcome: 'PRESENT' },
      },
    ]);
    db.staffLeave.findMany.mockResolvedValue([{ staffId: dayOff.id }]);

    const result = await service.assignees(
      actor('MANAGER', ['housekeeping:assign']),
      { page: 1, limit: 20 },
    );

    expect(result.data[0]).toMatchObject({
      id: overnight.id,
      openTaskCount: 2,
      currentShift: {
        startsAt: shiftStart.toISOString(),
        endsAt: shiftEnd.toISOString(),
      },
      availabilityWarnings: ['ABSENT_ATTENDANCE'],
    });
    expect(result.data[1]?.availabilityWarnings).toEqual(
      expect.arrayContaining(['APPROVED_LEAVE', 'DAY_OFF', 'NO_CURRENT_SHIFT']),
    );
    expect(result.data[2]?.availabilityWarnings).toEqual(['NO_CURRENT_SHIFT']);
    expect(result.data[3]?.availabilityWarnings).toEqual([
      'EXCUSED_ATTENDANCE',
    ]);
    expect(result.data[4]?.availabilityWarnings).toEqual([]);
    expect(result.data[5]?.availabilityWarnings).toEqual([]);
    expect(result.data[0]).not.toHaveProperty('email');
    expect(result.data[0]).not.toHaveProperty('phone');
  });

  it('filters My Tasks through the authenticated user linked profile', async () => {
    db.staffProfile.findUnique.mockResolvedValue({ id: staffId });
    await service.list(actor('HOUSEKEEPING', ['housekeeping:read']), {
      mine: true,
      page: 1,
      limit: 20,
    });

    expect(db.housekeepingTask.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: [{ assignedToStaffId: staffId }],
        }) as unknown,
      }),
    );
  });

  it('associates existing open manual work with checkout without creating a duplicate', async () => {
    db.housekeepingTask.findFirst.mockResolvedValue({
      id: taskId,
      reservationId: null,
      source: 'MANUAL',
    });

    await service.createCheckoutTasks(
      db as never,
      'f33b6e04-64f1-4cc8-a468-57f92ca4c66a',
      [unitId],
      actorId,
      {},
    );

    expect(db.housekeepingTask.update).toHaveBeenCalledWith({
      where: { id: taskId },
      data: { reservationId: 'f33b6e04-64f1-4cc8-a468-57f92ca4c66a' },
    });
    expect(db.housekeepingTask.create).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'HOUSEKEEPING_TASK_CHECKOUT_ASSOCIATED',
      }),
      db,
    );
  });

  it('creates unassigned checkout tasks for released units', async () => {
    db.housekeepingTask.findFirst.mockResolvedValue(null);
    db.housekeepingTask.create.mockResolvedValue({ id: taskId });

    await service.createCheckoutTasks(
      db as never,
      'f33b6e04-64f1-4cc8-a468-57f92ca4c66a',
      [unitId],
      actorId,
      {},
    );

    expect(db.housekeepingTask.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          accommodationUnitId: unitId,
          source: 'CHECKOUT',
          notes: 'Turnover cleaning after checkout',
        }) as unknown,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'HOUSEKEEPING_TASK_CREATED' }),
      db,
    );
  });

  it('converts an open-task unique violation into a conflict', async () => {
    db.housekeepingTask.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: '7.9.1',
      }),
    );

    await expect(
      service.createManual(
        actor('FRONT_DESK', ['housekeeping:create']),
        { accommodationUnitId: unitId, priority: 'NORMAL' },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
