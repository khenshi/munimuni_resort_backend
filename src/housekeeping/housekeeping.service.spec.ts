import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { HousekeepingService } from './housekeeping.service';

const unitId = '1c0a8b6e-1e8e-4fc9-9f44-96b0af2b7de6';
const taskId = 'a6b4b1c3-1ebf-4f5f-9d4c-018d6dcfef6a';
const actorId = 'a2b8f1e0-0d11-4d07-9fd5-1bf2c8ce4c14';
const actor = {
  sub: actorId,
  permissions: ['housekeeping:update'],
} as never;

function user(id = actorId) {
  return {
    id,
    firstName: 'House',
    lastName: 'Keeper',
    role: { key: 'HOUSEKEEPING' },
  };
}

function task(
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' = 'PENDING',
  assigned = false,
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
    assignedTo: assigned ? user() : null,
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
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    accommodationUnit: { findUnique: jest.fn() },
    user: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new HousekeepingService(db as never, audit as never);

  beforeEach(() => {
    jest.clearAllMocks();
    db.$transaction.mockImplementation((callback: (tx: typeof db) => unknown) =>
      callback(db),
    );
    db.$queryRaw.mockResolvedValue([]);
    db.accommodationUnit.findUnique.mockResolvedValue({ id: unitId });
    db.user.findFirst.mockResolvedValue({ id: actorId });
  });

  it('creates an unassigned manual task and records an audit event', async () => {
    const created = task();
    db.housekeepingTask.create.mockResolvedValue(created);

    const result = await service.createManual(
      actor,
      { accommodationUnitId: unitId, priority: 'HIGH', notes: 'Spill cleanup' },
      {},
    );

    expect(result.status).toBe('PENDING');
    expect(result.assignedTo).toBeNull();
    expect(db.housekeepingTask.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          source: 'MANUAL',
          priority: 'HIGH',
        }) as unknown,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'HOUSEKEEPING_TASK_CREATED' }),
      db,
    );
  });

  it('rejects a second open task for the same unit', async () => {
    db.housekeepingTask.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: '7.9.1',
      }),
    );

    await expect(
      service.createManual(
        actor,
        { accommodationUnitId: unitId, priority: 'NORMAL' },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('claims, starts, and completes work while preserving the state transitions', async () => {
    const pending = task('PENDING');
    const claimed = task('PENDING', true);
    const started = task('IN_PROGRESS', true);
    const completed = task('COMPLETED', true);
    db.housekeepingTask.findUnique
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce(started);
    db.housekeepingTask.update
      .mockResolvedValueOnce(claimed)
      .mockResolvedValueOnce(started)
      .mockResolvedValueOnce(completed);

    await service.claim(actor, taskId, {});
    await service.start(actor, taskId, {});
    const result = await service.complete(actor, taskId, {});

    expect(result.status).toBe('COMPLETED');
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

  it('creates an unassigned checkout task for every released unit', async () => {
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
});
