import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import { Prisma } from '../generated/prisma/client';
import { HousekeepingService } from './housekeeping.service';

const roomLocation = {
  id: '86873bbb-f21c-4cb4-86a1-ad042d296173',
  type: 'ROOM',
  name: 'Deluxe Room 1',
  accommodationUnitId: '1c0a8b6e-1e8e-4fc9-9f44-96b0af2b7de6',
  accommodationUnit: {
    id: '1c0a8b6e-1e8e-4fc9-9f44-96b0af2b7de6',
    code: 'DLX-01',
    name: 'Deluxe Room 1',
  },
};
const unitId = '1c0a8b6e-1e8e-4fc9-9f44-96b0af2b7de6';
const taskId = 'a6b4b1c3-1ebf-4f5f-9d4c-018d6dcfef6a';
const actorId = 'a2b8f1e0-0d11-4d07-9fd5-1bf2c8ce4c14';
const accommodationTypeId = 'e36f6f15-ef1a-4ec1-8f9e-0a5ce9a9b0aa';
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
    version: 1,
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
        id: accommodationTypeId,
        name: 'Deluxe Room',
      },
    },
    taskType: {
      id: 'd0b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d',
      code: 'POST_CHECKOUT',
      name: 'Post-Checkout Cleaning',
    },
    materialRequirements: [],
    roomMaterialTargets: [],
    roomInspections: [],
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
    housekeepingTaskType: { findUnique: jest.fn() },
    housekeepingTaskTypeMaterial: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    accommodationTypeMaterialStandard: { findMany: jest.fn() },
    accommodationUnitMaterialAddition: { findMany: jest.fn() },
    housekeepingMaterial: { findMany: jest.fn() },
    housekeepingMaterialBalance: { findMany: jest.fn() },
    housekeepingTaskMaterialAllocation: {
      findMany: jest.fn(),
      update: jest.fn(),
    },
    housekeepingTaskDisposition: { create: jest.fn() },
    housekeepingTaskMaterialRequirement: {
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    housekeepingTaskRoomMaterialTarget: {
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    housekeepingTaskRoomInspection: {
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    housekeepingTaskOperation: {
      findUnique: jest.fn(),
      create: jest.fn(),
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
    db.accommodationUnit.findUnique.mockResolvedValue({
      id: unitId,
      accommodationTypeId,
    });
    db.housekeepingTask.findUnique.mockResolvedValue(task());
    db.housekeepingTaskType.findUnique.mockImplementation(
      ({ where }: { where: { code?: string; id?: string } }) =>
        Promise.resolve({
          id: where.id ?? 'general-task-type-id',
          isActive: true,
          includeRoomMaterials: where.code === 'POST_CHECKOUT',
        }),
    );
    db.housekeepingTaskTypeMaterial.findMany.mockResolvedValue([]);
    db.accommodationTypeMaterialStandard.findMany.mockResolvedValue([]);
    db.accommodationUnitMaterialAddition.findMany.mockResolvedValue([]);
    db.housekeepingMaterial.findMany.mockResolvedValue([]);
    db.housekeepingMaterialBalance.findMany.mockResolvedValue([]);
    db.housekeepingTaskMaterialAllocation.findMany
      .mockReset()
      .mockResolvedValue([]);
    db.housekeepingTaskMaterialRequirement.createMany.mockResolvedValue({
      count: 0,
    });
    db.housekeepingTaskMaterialRequirement.deleteMany.mockResolvedValue({
      count: 0,
    });
    db.housekeepingTaskRoomMaterialTarget.createMany.mockResolvedValue({
      count: 0,
    });
    db.housekeepingTaskRoomMaterialTarget.deleteMany.mockResolvedValue({
      count: 0,
    });
    db.housekeepingTaskRoomInspection.createMany.mockResolvedValue({
      count: 0,
    });
    db.housekeepingTaskRoomInspection.deleteMany.mockResolvedValue({
      count: 0,
    });
    db.housekeepingTaskOperation.findUnique.mockResolvedValue(null);
    db.housekeepingTaskOperation.create.mockResolvedValue({
      id: 'operation-id',
    });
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

  it('previews the stored task snapshot and aggregates material shortages', async () => {
    const materialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    const assigned = employee();
    db.housekeepingTask.findUnique.mockResolvedValue({
      ...task('PENDING', assigned),
      materialRequirements: [
        {
          quantity: new Prisma.Decimal('2'),
          material: {
            id: materialId,
            sku: 'TEST-DETERGENT',
            name: 'Test Detergent',
            kind: 'CONSUMABLE',
            status: 'ACTIVE',
            unit: {
              id: 'b0b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d',
              code: 'LITER',
              symbol: 'L',
            },
          },
        },
      ],
    });
    db.housekeepingMaterial.findMany.mockResolvedValue([
      {
        id: materialId,
        status: 'ACTIVE',
        balances: [{ quantity: new Prisma.Decimal('1') }],
      },
    ]);
    db.housekeepingTask.findFirst.mockResolvedValue(null);

    const result = await service.startPreview(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
    );

    expect(result.canStart).toBe(false);
    expect(result.blockers).toEqual([
      {
        code: 'MATERIAL_SHORTAGE',
        message: 'One or more required materials are insufficient.',
      },
    ]);
    expect(result.materials[0]).toMatchObject({
      required: '2',
      available: '1',
      shortage: '1',
      issueQuantity: '2',
    });
    expect(db.housekeepingTaskTypeMaterial.findMany).not.toHaveBeenCalled();
  });

  it('previews outstanding task holdings for completion without writing movements', async () => {
    const assigned = employee();
    const materialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    db.housekeepingTask.findUnique.mockResolvedValue(
      task('IN_PROGRESS', assigned),
    );
    db.housekeepingTaskMaterialAllocation.findMany.mockResolvedValue([
      {
        id: 'c9b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d',
        materialId,
        quantity: new Prisma.Decimal('2'),
        location: roomLocation,
        locationId: roomLocation.id,
        accommodationUnitId: unitId,
        housekeepingTaskId: taskId,
        material: {
          id: materialId,
          sku: 'TEST-TOWEL',
          name: 'Test Towels',
          kind: 'REUSABLE',
          status: 'ACTIVE',
          unit: {
            id: 'b0b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d',
            code: 'PIECE',
            symbol: 'pc',
          },
        },
      },
    ]);

    const result = await service.completionPreview(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
    );

    expect(result.canComplete).toBe(true);
    expect(result.outstandingAllocations).toHaveLength(1);
    expect(result.outstandingAllocations[0]).toMatchObject({
      material: { sku: 'TEST-TOWEL' },
      quantity: '2',
      location: roomLocation,
    });
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
  });

  it('combines room standards, additions, and recorded holdings without issuing stock', async () => {
    const materialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    const material = {
      id: materialId,
      sku: 'TEST-TOWEL',
      name: 'Test Towels',
      kind: 'REUSABLE',
      status: 'ACTIVE',
      unit: {
        id: 'b0b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d',
        code: 'PIECE',
        symbol: 'pc',
      },
    };
    db.accommodationUnit.findUnique.mockResolvedValue({
      id: unitId,
      code: 'DLX-01',
      name: 'Deluxe Room 1',
      status: 'ACTIVE',
      accommodationTypeId,
      accommodationType: { id: accommodationTypeId, name: 'Deluxe Room' },
    });
    db.accommodationTypeMaterialStandard.findMany.mockResolvedValue([
      { materialId, quantity: new Prisma.Decimal('4'), material },
    ]);
    db.accommodationUnitMaterialAddition.findMany.mockResolvedValue([
      { materialId, quantity: new Prisma.Decimal('2'), material },
    ]);
    db.housekeepingMaterialBalance.findMany.mockResolvedValue([
      {
        id: 'c9b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d',
        materialId,
        quantity: new Prisma.Decimal('4'),
        location: roomLocation,
        locationId: roomLocation.id,
        accommodationUnitId: unitId,
        housekeepingTaskId: null,
        material,
      },
    ]);

    const result = await service.roomInventory(unitId);

    expect(result.materials[0]).toMatchObject({
      standardQuantity: '4',
      additionQuantity: '2',
      targetQuantity: '6',
      roomQuantity: '4',
      shortage: '2',
      excess: '0',
    });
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
      { dispositions: [] },
    );

    expect(result.status).toBe('COMPLETED');
    expect(db.housekeepingTask.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: {
          assignedToStaffId: staffId,
          version: { increment: 1 },
        },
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
      expect.objectContaining({
        data: {
          assignedToStaffId: staffId,
          version: { increment: 1 },
        },
      }),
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
      expect.objectContaining({
        data: {
          assignedToStaffId: staffId,
          version: { increment: 1 },
        },
      }),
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
    await service.complete(manager, taskId, { dispositions: [] });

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

    await service.cancel(
      manager,
      taskId,
      { reason: 'Duplicate request', dispositions: [], verifyRoomReady: false },
      {},
    );
    expect(db.housekeepingTask.update).toHaveBeenCalledTimes(1);

    db.housekeepingTask.findUnique.mockResolvedValueOnce(
      task('PENDING', employee('outside-team', null, otherDepartmentId)),
    );
    db.departmentManager.findMany.mockResolvedValue([{ departmentId }]);
    await expect(
      service.cancel(
        manager,
        taskId,
        {
          reason: 'Duplicate request',
          dispositions: [],
          verifyRoomReady: false,
        },
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.housekeepingTask.update).toHaveBeenCalledTimes(1);
  });

  it('creates replacement work when the last cleaning task is cancelled', async () => {
    const manager = actor('MANAGER', ['housekeeping:cancel'], managerId);
    db.housekeepingTask.findUnique.mockResolvedValueOnce(task());
    db.housekeepingTask.findFirst.mockResolvedValue(null);
    db.housekeepingTask.create.mockResolvedValue({ id: 'replacement-task-id' });
    db.housekeepingTask.update.mockResolvedValue(task('CANCELLED'));

    await service.cancel(
      manager,
      taskId,
      { reason: 'Wrong assignee', dispositions: [], verifyRoomReady: false },
      {},
    );

    expect(db.housekeepingTask.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          source: 'MANUAL',
          reservationId: null,
          accommodationUnitId: unitId,
        }) as unknown,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'HOUSEKEEPING_TASK_CREATED',
        targetId: 'replacement-task-id',
      }),
      db,
    );
  });

  it('allows an administrator to verify readiness instead of creating replacement work', async () => {
    const admin = actor('ADMIN', ['housekeeping:cancel']);
    db.housekeepingTask.findUnique.mockResolvedValueOnce(task());
    db.housekeepingTask.findFirst.mockResolvedValue(null);
    db.housekeepingTask.update.mockResolvedValue(task('CANCELLED'));

    await service.cancel(
      admin,
      taskId,
      {
        reason: 'Room inspected and ready',
        dispositions: [],
        verifyRoomReady: true,
        readinessReason: 'Supervisor verified the room after cancellation',
      },
      {},
    );

    expect(db.housekeepingTask.create).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'HOUSEKEEPING_ROOM_READINESS_VERIFIED',
        targetType: 'ACCOMMODATION_UNIT',
        targetId: unitId,
      }),
      db,
    );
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
      service.complete(actor('HOUSEKEEPING', ['housekeeping:update']), taskId, {
        dispositions: [],
      }),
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

  it('lists tasks without requiring a short-lived read transaction', async () => {
    db.housekeepingTask.findMany.mockResolvedValue([task()]);
    db.housekeepingTask.count.mockResolvedValue(1);
    db.$transaction.mockRejectedValue(new Error('transaction timeout'));

    const result = await service.list(
      actor('HOUSEKEEPING', ['housekeeping:read']),
      { page: 1, limit: 10 },
    );

    expect(result.data).toHaveLength(1);
    expect(result.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
    expect(db.$transaction).not.toHaveBeenCalled();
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

  it('stacks checkout work instead of reusing an open manual task', async () => {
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
          source: 'CHECKOUT',
          reservationId: 'f33b6e04-64f1-4cc8-a468-57f92ca4c66a',
        }) as unknown,
      }),
    );
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'HOUSEKEEPING_TASK_CREATED',
      }),
      db,
    );
  });

  it('snapshots checkout requirements from the post-checkout templates and room configuration', async () => {
    const materialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    db.housekeepingTask.findFirst.mockResolvedValue(null);
    db.housekeepingTask.create.mockResolvedValue({ id: taskId });
    db.housekeepingTaskType.findUnique.mockResolvedValue({
      id: 'post-checkout-type-id',
      isActive: true,
      includeRoomMaterials: true,
    });
    db.housekeepingTaskTypeMaterial.findMany.mockResolvedValue([
      { materialId, quantity: '2' },
    ]);
    db.accommodationTypeMaterialStandard.findMany.mockResolvedValue([
      { materialId, quantity: '2' },
    ]);
    db.accommodationUnitMaterialAddition.findMany.mockResolvedValue([
      { materialId, quantity: '1' },
    ]);

    await service.createCheckoutTasks(
      db as never,
      'f33b6e04-64f1-4cc8-a468-57f92ca4c66a',
      [unitId],
      actorId,
      {},
    );

    const checkoutCalls = db.housekeepingTaskMaterialRequirement.createMany.mock
      .calls as unknown[][];
    const checkoutArgs = checkoutCalls[0]?.[0] as {
      data: Array<{
        materialId: string;
        quantity: { toString(): string };
      }>;
    };
    const data = checkoutArgs.data;
    expect(
      data.map((item) => [item.materialId, item.quantity.toString()]),
    ).toEqual([[materialId, '5']]);
    const targetCalls = db.housekeepingTaskRoomMaterialTarget.createMany.mock
      .calls as unknown[][];
    const targetArgs = targetCalls[0]?.[0] as {
      data: Array<{
        materialId: string;
        quantity: { toString(): string };
      }>;
    };
    expect(
      targetArgs.data.map((item) => [
        item.materialId,
        item.quantity.toString(),
      ]),
    ).toEqual([[materialId, '3']]);
  });

  it('does not duplicate a checkout task when the same checkout is retried', async () => {
    db.housekeepingTask.findFirst.mockResolvedValue({ id: taskId });

    await service.createCheckoutTasks(
      db as never,
      'f33b6e04-64f1-4cc8-a468-57f92ca4c66a',
      [unitId],
      actorId,
      {},
    );

    expect(db.housekeepingTask.create).not.toHaveBeenCalled();
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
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

  it('snapshots task templates, room standards, additions, and task-specific materials', async () => {
    const towelId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    const soapId = '3d00fd8c-27fa-4435-bcc9-c5d635beb319';
    const taskTypeId = 'd0b9a9aa-b3ec-4d18-b8af-d7c21fc6db5d';
    db.housekeepingTaskType.findUnique.mockResolvedValue({
      id: taskTypeId,
      isActive: true,
      includeRoomMaterials: true,
    });
    db.housekeepingTask.create.mockResolvedValue(task());
    db.housekeepingTaskTypeMaterial.findMany.mockResolvedValue([
      { materialId: towelId, quantity: '2' },
    ]);
    db.accommodationTypeMaterialStandard.findMany.mockResolvedValue([
      { materialId: towelId, quantity: '2' },
    ]);
    db.accommodationUnitMaterialAddition.findMany.mockResolvedValue([
      { materialId: towelId, quantity: '1' },
    ]);
    db.housekeepingMaterial.findMany.mockResolvedValue([
      { id: soapId, status: 'ACTIVE' },
    ]);

    await service.createManual(
      actor('FRONT_DESK', ['housekeeping:create']),
      {
        accommodationUnitId: unitId,
        taskTypeId,
        priority: 'NORMAL',
        additionalMaterials: [{ materialId: soapId, quantity: '3' }],
      },
      {},
    );

    const manualCalls = db.housekeepingTaskMaterialRequirement.createMany.mock
      .calls as unknown[][];
    const manualArgs = manualCalls[0]?.[0] as {
      data: Array<{
        materialId: string;
        quantity: { toString(): string };
      }>;
    };
    const data = manualArgs.data;
    expect(
      data.map((item) => ({
        materialId: item.materialId,
        quantity: item.quantity.toString(),
      })),
    ).toEqual([
      { materialId: towelId, quantity: '5' },
      { materialId: soapId, quantity: '3' },
    ]);
  });

  it('replaces only pending task requirements and leaves templates unchanged', async () => {
    const secondMaterialId = '3d00fd8c-27fa-4435-bcc9-c5d635beb319';
    const pending = task('PENDING', employee());
    db.housekeepingTask.findUnique.mockResolvedValueOnce(pending);
    db.housekeepingTask.update.mockResolvedValue({
      ...pending,
      materialRequirements: [
        {
          quantity: new Prisma.Decimal('2'),
          material: {
            id: secondMaterialId,
            sku: 'TEST-TOWEL',
            name: 'Test towel',
            kind: 'REUSABLE',
            status: 'ACTIVE',
            unit: { id: roleId, code: 'PIECE', symbol: null },
          },
        },
      ],
    });
    db.housekeepingMaterial.findMany.mockResolvedValue([
      { id: secondMaterialId, status: 'ACTIVE' },
    ]);

    const updated = await service.replaceMaterials(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      { materials: [{ materialId: secondMaterialId, quantity: '2' }] },
      {},
    );

    expect(
      db.housekeepingTaskMaterialRequirement.deleteMany,
    ).toHaveBeenCalledWith({ where: { taskId } });
    expect(
      db.housekeepingTaskMaterialRequirement.createMany,
    ).toHaveBeenCalledWith({
      data: [{ taskId, materialId: secondMaterialId, quantity: '2' }],
    });
    expect(db.housekeepingTaskTypeMaterial.deleteMany).not.toHaveBeenCalled();
    expect(updated.materials[0]?.material.kind).toBe('REUSABLE');
    expect(
      audit.record.mock.calls.some(
        ([input]: [{ action: string }]) =>
          input.action === 'HOUSEKEEPING_TASK_MATERIALS_UPDATED',
      ),
    ).toBe(true);
  });

  it('rejects material replacement for non-pending tasks and inactive materials', async () => {
    db.housekeepingTask.findUnique.mockResolvedValueOnce(
      task('IN_PROGRESS', employee()),
    );
    await expect(
      service.replaceMaterials(
        actor('HOUSEKEEPING', ['housekeeping:update']),
        taskId,
        { materials: [] },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      db.housekeepingTaskMaterialRequirement.deleteMany,
    ).not.toHaveBeenCalled();

    db.housekeepingTask.findUnique.mockResolvedValueOnce(
      task('PENDING', employee()),
    );
    db.housekeepingMaterial.findMany.mockResolvedValue([]);
    await expect(
      service.replaceMaterials(
        actor('HOUSEKEEPING', ['housekeeping:update']),
        taskId,
        {
          materials: [
            {
              materialId: '3d00fd8c-27fa-4435-bcc9-c5d635beb319',
              quantity: '1',
            },
          ],
        },
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('starts from the saved snapshot and returns every shortage without issuing stock', async () => {
    const firstMaterialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    const secondMaterialId = '3d00fd8c-27fa-4435-bcc9-c5d635beb319';
    const pending = {
      ...task('PENDING', employee()),
      materialRequirements: [
        {
          material: {
            id: firstMaterialId,
            sku: 'TOWEL',
            name: 'Towel',
            status: 'ACTIVE',
            unit: { id: 'unit-1', code: 'PIECE', symbol: 'pc' },
          },
          quantity: new Prisma.Decimal('3'),
        },
        {
          material: {
            id: secondMaterialId,
            sku: 'SOAP',
            name: 'Soap',
            status: 'ACTIVE',
            unit: { id: 'unit-2', code: 'BOTTLE', symbol: 'btl' },
          },
          quantity: new Prisma.Decimal('4'),
        },
      ],
    };
    db.housekeepingTask.findUnique.mockResolvedValue(pending);
    db.housekeepingMaterial.findMany.mockResolvedValue([
      {
        id: firstMaterialId,
        sku: 'TOWEL',
        name: 'Towel',
        status: 'ACTIVE',
        balances: [{ quantity: new Prisma.Decimal('1') }],
        unit: { code: 'PIECE', symbol: 'pc' },
      },
      {
        id: secondMaterialId,
        sku: 'SOAP',
        name: 'Soap',
        status: 'ACTIVE',
        balances: [{ quantity: new Prisma.Decimal('2') }],
        unit: { code: 'BOTTLE', symbol: 'btl' },
      },
    ]);
    const inventory = { createMovement: jest.fn() };
    const serviceWithInventory = new HousekeepingService(
      db as never,
      audit as never,
      undefined,
      inventory as never,
    );

    let error: unknown;
    try {
      await serviceWithInventory.start(
        actor('HOUSEKEEPING', ['housekeeping:update']),
        taskId,
        {},
      );
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'HOUSEKEEPING_TASK_MATERIAL_SHORTAGE',
      shortages: [
        {
          materialId: firstMaterialId,
          required: '3',
          available: '1',
          shortage: '2',
        },
        {
          materialId: secondMaterialId,
          required: '4',
          available: '2',
          shortage: '2',
        },
      ],
    });
    expect(inventory.createMovement).not.toHaveBeenCalled();
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
  });

  it('issues the saved snapshot on successful start without rereading templates', async () => {
    const materialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    const pending = {
      ...task('PENDING', employee()),
      materialRequirements: [
        {
          material: {
            id: materialId,
            sku: 'TOWEL',
            name: 'Towel',
            status: 'ACTIVE',
            unit: { id: 'unit-1', code: 'PIECE', symbol: 'pc' },
          },
          quantity: new Prisma.Decimal('3'),
        },
      ],
    };
    db.housekeepingTask.findUnique.mockResolvedValue(pending);
    db.housekeepingMaterial.findMany.mockResolvedValue([
      {
        id: materialId,
        sku: 'TOWEL',
        name: 'Towel',
        status: 'ACTIVE',
        balances: [{ quantity: new Prisma.Decimal('5') }],
        unit: { code: 'PIECE', symbol: 'pc' },
      },
    ]);
    db.housekeepingTask.update.mockResolvedValue({
      ...pending,
      status: 'IN_PROGRESS',
    });
    const inventory = {
      createMovement: jest.fn().mockResolvedValue({ id: 'movement-id' }),
      locationFor: jest.fn().mockResolvedValue(roomLocation),
    };
    const serviceWithInventory = new HousekeepingService(
      db as never,
      audit as never,
      undefined,
      inventory as never,
    );

    await serviceWithInventory.start(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      {},
    );

    expect(inventory.createMovement).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        housekeepingTaskId: taskId,
        lines: [{ materialId, quantity: '3' }],
      }),
      {},
      db,
    );
    expect(db.housekeepingTaskTypeMaterial.findMany).not.toHaveBeenCalled();
  });

  it('issues only the missing room target while preserving task work supplies', async () => {
    const materialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    const material = {
      id: materialId,
      sku: 'TOWEL',
      name: 'Towel',
      kind: 'REUSABLE',
      status: 'ACTIVE',
      unit: { id: 'unit-1', code: 'PIECE', symbol: 'pc' },
    };
    const pending = {
      ...task('PENDING', employee()),
      materialRequirements: [{ material, quantity: new Prisma.Decimal('6') }],
      roomMaterialTargets: [{ materialId, quantity: new Prisma.Decimal('4') }],
    };
    db.housekeepingTask.findUnique.mockResolvedValue(pending);
    db.housekeepingMaterial.findMany.mockResolvedValue([
      {
        id: materialId,
        sku: 'TOWEL',
        name: 'Towel',
        status: 'ACTIVE',
        balances: [{ quantity: new Prisma.Decimal('5') }],
        unit: { code: 'PIECE', symbol: 'pc' },
      },
    ]);
    db.housekeepingMaterialBalance.findMany.mockResolvedValue([
      {
        id: 'holding-1',
        materialId,
        quantity: new Prisma.Decimal('3'),
        location: roomLocation,
        locationId: roomLocation.id,
        accommodationUnitId: unitId,
        housekeepingTaskId: null,
        material,
      },
    ]);
    db.housekeepingTask.update.mockResolvedValue({
      ...pending,
      status: 'IN_PROGRESS',
    });
    const inventory = {
      createMovement: jest.fn().mockResolvedValue({ id: 'movement-id' }),
      locationFor: jest.fn().mockResolvedValue(roomLocation),
    };
    const serviceWithInventory = new HousekeepingService(
      db as never,
      audit as never,
      undefined,
      inventory as never,
    );

    await serviceWithInventory.start(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      {
        inspection: [
          {
            materialId,
            usableQuantity: '1',
            missingQuantity: '3',
            damagedQuantity: '0',
          },
        ],
      },
      {},
    );

    expect(inventory.createMovement).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lines: [{ materialId, quantity: '5' }],
      }),
      {},
      db,
    );
  });

  it('replenishes a room-target deficit before completing the task', async () => {
    const materialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    const material = {
      id: materialId,
      sku: 'PILLOW',
      name: 'Pillow',
      kind: 'REUSABLE',
      status: 'ACTIVE',
      unit: { id: 'unit-1', code: 'PIECE', symbol: 'pc' },
    };
    const inProgress = {
      ...task('IN_PROGRESS', employee()),
      materialRequirements: [{ material, quantity: new Prisma.Decimal('4') }],
      roomMaterialTargets: [{ materialId, quantity: new Prisma.Decimal('4') }],
    };
    db.housekeepingTask.findUnique.mockResolvedValue(inProgress);
    db.housekeepingTaskMaterialAllocation.findMany
      .mockResolvedValueOnce([
        {
          id: 'task-holding',
          materialId,
          quantity: new Prisma.Decimal('4'),
          location: roomLocation,
          locationId: roomLocation.id,
          accommodationUnitId: unitId,
          housekeepingTaskId: taskId,
          material,
        },
      ])
      .mockResolvedValueOnce([]);
    db.housekeepingTask.update.mockResolvedValue({
      ...inProgress,
      status: 'COMPLETED',
    });
    const inventory = {
      createMovement: jest.fn().mockResolvedValue({ id: 'movement-id' }),
      locationFor: jest.fn().mockResolvedValue(roomLocation),
    };
    const serviceWithInventory = new HousekeepingService(
      db as never,
      audit as never,
      undefined,
      inventory as never,
    );

    await serviceWithInventory.complete(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      {
        dispositions: [
          {
            sourceAllocationId: 'task-holding',
            type: 'RETURN_TO_STOCK',
            quantity: '4',
          },
        ],
      },
      {},
    );

    expect(inventory.createMovement).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({ type: 'RETURN_TO_STOCK' }),
      {},
      db,
      { allocateToTask: false, sourceAllocationId: 'task-holding' },
    );
    expect(inventory.createMovement).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        type: 'ISSUE',
        housekeepingTaskId: taskId,
        destinationLocationId: roomLocation.id,
        lines: [{ materialId, quantity: '4' }],
      }),
      {},
      db,
      { allocateToTask: false },
    );
    expect(db.housekeepingTask.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'COMPLETED' }) as unknown,
      }),
    );
  });

  it('requires a complete room inspection before starting a room-target task', async () => {
    const materialId = 'd1e3d1f8-b3a5-46e8-86b6-6f0d7f58e8e4';
    db.housekeepingTask.findUnique.mockResolvedValue({
      ...task('PENDING', employee()),
      materialRequirements: [],
      roomMaterialTargets: [{ materialId, quantity: new Prisma.Decimal('4') }],
    });

    let error: unknown;
    try {
      await service.start(
        actor('HOUSEKEEPING', ['housekeeping:update']),
        taskId,
        {},
      );
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'HOUSEKEEPING_TASK_ROOM_INSPECTION_REQUIRED',
      materialIds: [materialId],
    });
    expect(db.housekeepingTaskRoomInspection.createMany).not.toHaveBeenCalled();
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
  });

  it('replays a task start with the same operation key without issuing twice', async () => {
    const pending = task('PENDING', employee());
    const started = task('IN_PROGRESS', employee());
    const operationKey = 'd629857b-f83f-4a26-83c4-8da9ca947dc2';
    db.housekeepingTask.findUnique
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(started);
    db.housekeepingTask.update.mockResolvedValue(started);
    db.housekeepingTaskOperation.findUnique.mockResolvedValueOnce(null);

    await service.start(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      { operationKey, inspection: [] },
      {},
    );

    const operationCall = (
      db.housekeepingTaskOperation.create.mock.calls as unknown[][]
    )[0]?.[0] as { data: unknown };
    const operation = operationCall.data;
    db.housekeepingTaskOperation.findUnique.mockResolvedValueOnce(operation);

    const result = await service.start(
      actor('HOUSEKEEPING', ['housekeeping:update']),
      taskId,
      { operationKey, inspection: [] },
      {},
    );

    expect(result.status).toBe('IN_PROGRESS');
    expect(db.housekeepingTask.update).toHaveBeenCalledTimes(1);
    expect(db.housekeepingTaskOperation.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a stale start preview before issuing inventory or changing status', async () => {
    db.housekeepingTask.findUnique.mockResolvedValue({
      ...task('PENDING', employee()),
      version: 2,
    });
    const inventory = {
      createMovement: jest.fn().mockResolvedValue({ id: 'movement-id' }),
      locationFor: jest.fn().mockResolvedValue(roomLocation),
    };
    const serviceWithInventory = new HousekeepingService(
      db as never,
      audit as never,
      undefined,
      inventory as never,
    );

    let error: unknown;
    try {
      await serviceWithInventory.start(
        actor('HOUSEKEEPING', ['housekeeping:update']),
        taskId,
        {
          operationKey: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
          expectedVersion: 1,
          inspection: [],
        },
        {},
      );
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'HOUSEKEEPING_TASK_STALE_VERSION',
      expectedVersion: 1,
      currentVersion: 2,
    });
    expect(inventory.createMovement).not.toHaveBeenCalled();
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
  });

  it('rejects stale completion and cancellation requests before settlement', async () => {
    db.housekeepingTask.findUnique.mockResolvedValueOnce({
      ...task('IN_PROGRESS', employee()),
      version: 2,
    });
    let error: unknown;
    try {
      await service.complete(
        actor('HOUSEKEEPING', ['housekeeping:update']),
        taskId,
        {
          operationKey: 'c3ab3bd0-b136-45d3-a97d-c25c32cc7469',
          expectedVersion: 1,
          dispositions: [],
        },
        {},
      );
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'HOUSEKEEPING_TASK_STALE_VERSION',
    });

    db.housekeepingTask.findUnique.mockResolvedValueOnce({
      ...task('PENDING', employee()),
      version: 2,
    });
    error = undefined;
    try {
      await service.cancel(
        actor('HOUSEKEEPING', ['housekeeping:cancel']),
        taskId,
        {
          operationKey: '7df3616b-17ce-453b-8754-405011f62f5e',
          expectedVersion: 1,
          reason: 'Stale preview test',
          dispositions: [],
          verifyRoomReady: false,
        },
        {},
      );
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'HOUSEKEEPING_TASK_STALE_VERSION',
    });
    expect(db.housekeepingTask.update).not.toHaveBeenCalled();
  });
  function splitFixture() {
    const material = {
      id: 'ba5dfc92-c765-4bd1-9a4c-af46cbb296db',
      sku: 'TOWEL',
      name: 'Towels',
      kind: 'REUSABLE',
      status: 'ACTIVE',
      unit: { id: roleId, code: 'PIECE', symbol: 'pc' },
    };
    const current = {
      ...task('IN_PROGRESS', employee()),
      taskType: { id: roleId, code: 'GENERAL', name: 'General' },
      roomMaterialTargets: [],
    };
    db.housekeepingTask.findUnique.mockResolvedValue(current);
    db.housekeepingTask.update.mockResolvedValue({
      ...current,
      status: 'COMPLETED',
    });
    db.housekeepingTaskMaterialAllocation.findMany.mockResolvedValue([
      {
        id: 'allocation-1',
        materialId: material.id,
        material,
        locationId: roomLocation.id,
        location: roomLocation,
        quantity: new Prisma.Decimal('5'),
      },
    ]);
    const inventory = {
      locationFor: jest.fn().mockResolvedValue({ id: 'processing-location' }),
      createMovement: jest.fn().mockResolvedValue({ id: 'movement-1' }),
    };
    const subject = new HousekeepingService(
      db as never,
      audit as never,
      undefined,
      inventory as never,
    );
    return { subject, inventory, current, material };
  }

  it('settles one allocation into keep, laundry, and damaged quantities exactly once', async () => {
    const f = splitFixture();
    await f.subject.complete(
      actor('ADMIN', ['housekeeping:update']),
      taskId,
      {
        dispositions: [
          {
            sourceAllocationId: 'allocation-1',
            type: 'KEEP_IN_ROOM',
            quantity: '2',
          },
          {
            sourceAllocationId: 'allocation-1',
            type: 'TRANSFER',
            quantity: '2',
            destinationLocation: 'LAUNDRY',
          },
          {
            sourceAllocationId: 'allocation-1',
            type: 'DISPOSE',
            quantity: '1',
            reason: 'Torn',
          },
        ],
      },
      {},
    );
    expect(db.housekeepingTaskMaterialAllocation.update).toHaveBeenCalledWith({
      where: { id: 'allocation-1' },
      data: { quantity: { decrement: new Prisma.Decimal('2') } },
    });
    expect(f.inventory.createMovement).toHaveBeenCalledTimes(2);
    expect(f.inventory.createMovement).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        type: 'TRANSFER',
        sourceLocationId: roomLocation.id,
        destinationLocationId: 'processing-location',
        lines: [{ materialId: f.material.id, quantity: '2' }],
      }),
      {},
      db,
      { allocateToTask: false, sourceAllocationId: 'allocation-1' },
    );
    expect(db.housekeepingTaskDisposition.create).toHaveBeenCalledTimes(3);
    expect(db.housekeepingTaskDisposition.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'KEEP_IN_ROOM',
        movementId: null,
      }) as unknown,
    });
    expect(db.housekeepingTask.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'COMPLETED' }) as unknown,
      }),
    );
  });

  it.each(['4.999', '5.001'])(
    'rejects split total %s before recording any movement or disposition',
    async (quantity) => {
      const f = splitFixture();
      await expect(
        f.subject.complete(
          actor('ADMIN', []),
          taskId,
          {
            dispositions: [
              {
                sourceAllocationId: 'allocation-1',
                type: 'KEEP_IN_ROOM',
                quantity,
              },
            ],
          },
          {},
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(f.inventory.createMovement).not.toHaveBeenCalled();
      expect(db.housekeepingTaskDisposition.create).not.toHaveBeenCalled();
      expect(db.housekeepingTask.update).not.toHaveBeenCalled();
    },
  );

  it('rejects settling another task allocation', async () => {
    const f = splitFixture();
    await expect(
      f.subject.complete(
        actor('ADMIN', []),
        taskId,
        {
          dispositions: [
            {
              sourceAllocationId: 'other-task-allocation',
              type: 'KEEP_IN_ROOM',
              quantity: '5',
            },
          ],
        },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.inventory.createMovement).not.toHaveBeenCalled();
    expect(db.housekeepingTaskMaterialAllocation.update).not.toHaveBeenCalled();
  });

  it('cancels with split settlement and preserves explicit administrator readiness verification', async () => {
    const f = splitFixture();
    db.housekeepingTask.update.mockResolvedValue({
      ...f.current,
      status: 'CANCELLED',
    });
    await f.subject.cancel(
      actor('ADMIN', ['housekeeping:cancel']),
      taskId,
      {
        reason: 'Work cancelled',
        verifyRoomReady: true,
        readinessReason: 'Room inspected',
        dispositions: [
          {
            sourceAllocationId: 'allocation-1',
            type: 'KEEP_IN_ROOM',
            quantity: '2',
          },
          {
            sourceAllocationId: 'allocation-1',
            type: 'RETURN_TO_STOCK',
            quantity: '3',
          },
        ],
      },
      {},
    );
    expect(f.inventory.createMovement).toHaveBeenCalledTimes(1);
    expect(db.housekeepingTaskDisposition.create).toHaveBeenCalledTimes(2);
    expect(db.housekeepingTask.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CANCELLED' }) as unknown,
      }),
    );
  });

  it('replays completed split settlement and rejects changed operation intent', async () => {
    const f = splitFixture();
    const who = actor('ADMIN', []);
    const dto = {
      operationKey: 'a443b4fc-65e1-4f88-9c37-be2c2ece5a72',
      dispositions: [
        {
          sourceAllocationId: 'allocation-1',
          type: 'KEEP_IN_ROOM' as const,
          quantity: '5',
        },
      ],
    };
    await f.subject.complete(who, taskId, dto, {});
    const saved = (
      db.housekeepingTaskOperation.create.mock.calls as unknown[][]
    )[0][0] as {
      data: object;
    };
    db.housekeepingTaskOperation.findUnique.mockResolvedValue(saved.data);
    db.housekeepingTask.findUnique.mockResolvedValue({
      ...f.current,
      status: 'COMPLETED',
    });
    await f.subject.complete(who, taskId, dto, {});
    expect(db.housekeepingTaskDisposition.create).toHaveBeenCalledTimes(1);
    await expect(
      f.subject.complete(who, taskId, { ...dto, dispositions: [] }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
