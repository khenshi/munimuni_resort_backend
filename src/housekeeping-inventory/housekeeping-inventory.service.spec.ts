import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {
  CreateHousekeepingMaterialMovementDto,
  ListHousekeepingMaterialMovementsQueryDto,
} from './dto/housekeeping-inventory.dto';
import { HousekeepingInventoryService } from './housekeeping-inventory.service';

const materialId = '0d4a8a2e-2a18-4e1f-b7dc-f9f6c53e4e2b';
const taskId = 'a6b4b1c3-1ebf-4f5f-9d4c-018d6dcfef6a';
const roomId = 'a2b8f1e0-0d11-4d07-9fd5-1bf2c8ce4c14';
const actor = { sub: randomUUID(), role: 'HOUSEKEEPING' } as never;
const now = new Date('2026-10-17T08:00:00Z');
type Location = {
  id: string;
  key: string;
  type: 'ROOM' | 'STOCKROOM' | 'LAUNDRY' | 'MAINTENANCE' | 'GENERAL_USE';
  name: string;
  accommodationUnitId: string | null;
  accommodationUnit: { id: string; code: string; name: string } | null;
};
type Balance = {
  id: string;
  materialId: string;
  locationId: string;
  quantity: Prisma.Decimal;
};
type Allocation = Balance & { housekeepingTaskId: string };
function setup(kind: 'CONSUMABLE' | 'REUSABLE' = 'CONSUMABLE') {
  const locations = new Map<string, Location>();
  for (const type of [
    'STOCKROOM',
    'GENERAL_USE',
    'LAUNDRY',
    'MAINTENANCE',
    'ROOM',
  ] as const)
    locations.set(type, {
      id: randomUUID(),
      key: type === 'ROOM' ? `ROOM:${roomId}` : type,
      type,
      name: type,
      accommodationUnitId: type === 'ROOM' ? roomId : null,
      accommodationUnit:
        type === 'ROOM' ? { id: roomId, code: 'R1', name: 'Room 1' } : null,
    });
  const loc = (type: string) => locations.get(type)!;
  const balances = new Map<string, Balance>();
  const allocations = new Map<string, Allocation>();
  const unit = {
    id: randomUUID(),
    code: 'PIECE',
    symbol: 'pc',
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  const material = {
    id: materialId,
    sku: 'TEST-01',
    name: 'Test',
    description: null,
    kind,
    unitId: unit.id,
    unit,
    lowStockThreshold: new Prisma.Decimal(5),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
  };
  const view = () => ({
    ...material,
    balances: [...balances.values()]
      .filter((item) => item.quantity.gt(0))
      .map((item) => ({
        ...item,
        location: [...locations.values()].find(
          (location) => location.id === item.locationId,
        )!,
      })),
    taskAllocations: [...allocations.values()].filter((item) =>
      item.quantity.gt(0),
    ),
  });
  type Header = Prisma.HousekeepingMaterialMovementUncheckedCreateInput;
  type History = {
    id: string;
    idempotencyFingerprint: string;
    idempotencyKey: string;
    type: string;
    housekeepingTaskId: string | null;
    reference: string | null;
    reason: string | null;
    createdAt: Date;
    createdBy: {
      id: string;
      firstName: string;
      lastName: string;
      role: { key: string };
    };
    lines: unknown[];
  };
  const headers = new Map<string, History>();
  const mutate = (
    current: Prisma.Decimal,
    value:
      | Prisma.Decimal
      | { increment?: Prisma.Decimal; decrement?: Prisma.Decimal },
  ) =>
    value instanceof Prisma.Decimal
      ? value
      : current.add(value.increment ?? 0).sub(value.decrement ?? 0);
  const db = {
    housekeepingMaterialUnit: {
      findUnique: jest.fn().mockResolvedValue(unit),
      create: jest
        .fn()
        .mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
          ...unit,
          ...data,
        })),
      update: jest
        .fn()
        .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
          Object.assign(unit, data),
        ),
      findMany: jest.fn().mockResolvedValue([unit]),
      count: jest.fn().mockResolvedValue(1),
    },
    housekeepingMaterialMovementLine: { count: jest.fn().mockResolvedValue(0) },
    accommodationTypeMaterialStandard: {
      count: jest.fn().mockResolvedValue(0),
    },
    housekeepingTaskTypeMaterial: { count: jest.fn().mockResolvedValue(0) },
    housekeepingMaterial: {
      create: jest.fn().mockImplementation(view),
      findUnique: jest.fn().mockImplementation(view),
      findMany: jest.fn().mockImplementation(() => [view()]),
      count: jest.fn().mockResolvedValue(1),
      update: jest
        .fn()
        .mockImplementation(({ data }: { data: Partial<typeof material> }) => {
          Object.assign(
            material,
            Object.fromEntries(
              Object.entries(data).filter(([, value]) => value !== undefined),
            ),
          );
          return view();
        }),
    },
    housekeepingInventoryLocation: {
      findUnique: jest
        .fn()
        .mockImplementation(
          ({ where }: { where: { key: string } }) =>
            [...locations.values()].find((item) => item.key === where.key) ??
            null,
        ),
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
          [...locations.values()].filter((item) =>
            where.id.in.includes(item.id),
          ),
        ),
      upsert: jest.fn(),
    },
    housekeepingMaterialBalance: {
      update: jest.fn().mockImplementation(
        ({
          where,
          data,
        }: {
          where: {
            materialId_locationId: { materialId: string; locationId: string };
          };
          data: { quantity: { decrement: Prisma.Decimal } };
        }) => {
          const item = balances.get(where.materialId_locationId.locationId)!;
          item.quantity = item.quantity.sub(data.quantity.decrement);
          return item;
        },
      ),
      upsert: jest
        .fn()
        .mockImplementation(
          ({
            where,
            create,
            update,
          }: {
            where: { materialId_locationId: { locationId: string } };
            create: Omit<Balance, 'id'>;
            update: { quantity: { increment: Prisma.Decimal } };
          }) => {
            const key = where.materialId_locationId.locationId;
            const existing = balances.get(key);
            if (existing) {
              existing.quantity = existing.quantity.add(
                update.quantity.increment,
              );
              return existing;
            }
            const item = { ...create, id: randomUUID() };
            balances.set(key, item);
            return item;
          },
        ),
    },
    housekeepingTaskMaterialAllocation: {
      findMany: jest.fn().mockImplementation(
        ({
          where,
        }: {
          where: {
            materialId?: string;
            locationId?: string;
            housekeepingTaskId?: string;
          };
        }) =>
          [...allocations.values()].filter(
            (item) =>
              item.quantity.gt(0) &&
              (!where.materialId || where.materialId === item.materialId) &&
              (!where.locationId || where.locationId === item.locationId) &&
              (!where.housekeepingTaskId ||
                where.housekeepingTaskId === item.housekeepingTaskId),
          ),
      ),
      update: jest
        .fn()
        .mockImplementation(
          ({
            where,
            data,
          }: {
            where: { id: string };
            data: { quantity: Prisma.Decimal | { decrement: Prisma.Decimal } };
          }) => {
            const item = allocations.get(where.id)!;
            item.quantity = mutate(item.quantity, data.quantity);
            return item;
          },
        ),
      upsert: jest
        .fn()
        .mockImplementation(
          ({
            create,
            update,
          }: {
            create: Omit<Allocation, 'id'>;
            update: { quantity: { increment: Prisma.Decimal } };
          }) => {
            const existing = [...allocations.values()].find(
              (item) =>
                item.housekeepingTaskId === create.housekeepingTaskId &&
                item.materialId === create.materialId &&
                item.locationId === create.locationId,
            );
            if (existing) {
              existing.quantity = existing.quantity.add(
                update.quantity.increment,
              );
              return existing;
            }
            const item = { ...create, id: randomUUID() };
            allocations.set(item.id, item);
            return item;
          },
        ),
    },
    housekeepingTask: {
      findUnique: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: string } }) => ({
          id: where.id,
          status: 'IN_PROGRESS',
          accommodationUnitId: roomId,
        })),
    },
    accommodationUnit: {
      findUnique: jest.fn().mockResolvedValue({ id: roomId, name: 'Room 1' }),
    },
    housekeepingMaterialMovement: {
      findUnique: jest
        .fn()
        .mockImplementation(
          ({ where }: { where: { idempotencyKey?: string; id?: string } }) =>
            [...headers.values()].find(
              (item) =>
                item.idempotencyKey === where.idempotencyKey ||
                item.id === where.id,
            ) ?? null,
        ),
      findUniqueOrThrow: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: string } }) =>
          headers.get(where.id),
        ),
      create: jest.fn().mockImplementation(({ data }: { data: Header }) => {
        const lines = (
          data.lines as { create: Record<string, unknown>[] }
        ).create.map((line) => ({
          ...line,
          id: randomUUID(),
          material,
          sourceLocationSnapshot:
            line.sourceLocationSnapshot === Prisma.JsonNull
              ? null
              : structuredClone(line.sourceLocationSnapshot),
          destinationLocationSnapshot:
            line.destinationLocationSnapshot === Prisma.JsonNull
              ? null
              : structuredClone(line.destinationLocationSnapshot),
        }));
        const record = {
          ...data,
          id: randomUUID(),
          housekeepingTaskId: data.housekeepingTaskId ?? null,
          reference: data.reference ?? null,
          reason: data.reason ?? null,
          lines,
          createdAt: now,
          createdBy: {
            id: actorId,
            firstName: 'House',
            lastName: 'Keeper',
            role: { key: 'HOUSEKEEPING' },
          },
        };
        headers.set(record.id, record);
        return record;
      }),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(),
  };
  const actorId = randomUUID();
  db.$transaction.mockImplementation(
    async (operation: ((tx: typeof db) => unknown) | Promise<unknown>[]) => {
      if (Array.isArray(operation)) return Promise.all(operation);
      const savedBalances = new Map(
        [...balances].map(([key, item]) => [key, { ...item }]),
      );
      const savedAllocations = new Map(
        [...allocations].map(([key, item]) => [key, { ...item }]),
      );
      const savedHeaders = new Map(headers);
      try {
        return await operation(db);
      } catch (error) {
        balances.clear();
        savedBalances.forEach((item, key) => balances.set(key, item));
        allocations.clear();
        savedAllocations.forEach((item, key) => allocations.set(key, item));
        headers.clear();
        savedHeaders.forEach((item, key) => headers.set(key, item));
        throw error;
      }
    },
  );
  const audit = { record: jest.fn() };
  const service = new HousekeepingInventoryService(db as never, audit as never);
  const post = (
    input: Omit<CreateHousekeepingMaterialMovementDto, 'idempotencyKey'> & {
      idempotencyKey?: string;
    },
  ) =>
    service.createMovement(
      actor,
      { ...input, idempotencyKey: input.idempotencyKey ?? randomUUID() },
      {},
    );
  const stockIn = (quantity = '10') =>
    post({ type: 'STOCK_IN', lines: [{ materialId, quantity }] });
  const issue = (
    quantity = '10',
    type = 'GENERAL_USE',
    housekeepingTaskId?: string,
  ) =>
    post({
      type: 'ISSUE',
      destinationLocationId: loc(type).id,
      housekeepingTaskId,
      lines: [{ materialId, quantity }],
    });
  const close = (
    type: 'CONSUME' | 'RETURN_TO_STOCK' | 'DISPOSE',
    quantity: string,
    source = 'GENERAL_USE',
    housekeepingTaskId?: string,
  ) =>
    post({
      type,
      sourceLocationId: loc(source).id,
      housekeepingTaskId,
      reason: type === 'DISPOSE' ? 'Damaged' : undefined,
      lines: [{ materialId, quantity }],
    });
  return {
    db,
    material,
    service,
    audit,
    locations,
    loc,
    balances,
    allocations,
    headers,
    post,
    stockIn,
    issue,
    close,
  };
}
describe('HousekeepingInventoryService location inventory', () => {
  it('preserves unit catalog listing, creation, editing, deactivation, and audit records', async () => {
    const f = setup();
    expect(
      (await f.service.listMaterialUnits({ page: 1, limit: 20 })).data,
    ).toHaveLength(1);
    expect(
      await f.service.createMaterialUnit(
        actor,
        { code: 'CUSTOM', symbol: 'ct' },
        {},
      ),
    ).toMatchObject({ code: 'CUSTOM', symbol: 'ct' });
    expect(
      await f.service.updateMaterialUnit(
        actor,
        f.material.unitId,
        { symbol: 'item', isActive: false },
        {},
      ),
    ).toMatchObject({ symbol: 'item', isActive: false });
    expect(f.audit.record).toHaveBeenCalledTimes(2);
    await expect(
      f.service.createMaterial(
        actor,
        {
          sku: 'NEW',
          name: 'New',
          kind: 'CONSUMABLE',
          unitId: f.material.unitId,
          lowStockThreshold: '0',
        },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    f.db.housekeepingMaterialUnit.findUnique.mockResolvedValueOnce(null);
    await expect(
      f.service.getMaterialUnit(randomUUID()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it.each(['movement', 'standard', 'template'] as const)(
    'preserves material unit-change protection for %s references',
    async (reference) => {
      const f = setup();
      f.db.housekeepingMaterialUnit.findUnique.mockResolvedValue({
        ...f.material.unit,
        id: randomUUID(),
      });
      const count =
        reference === 'movement'
          ? f.db.housekeepingMaterialMovementLine.count
          : reference === 'standard'
            ? f.db.accommodationTypeMaterialStandard.count
            : f.db.housekeepingTaskTypeMaterial.count;
      count.mockResolvedValueOnce(1);
      await expect(
        f.service.updateMaterial(
          actor,
          materialId,
          { unitId: randomUUID() },
          {},
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(f.db.housekeepingMaterial.update).not.toHaveBeenCalled();
    },
  );
  it('preserves material metadata edits and zero-stock retirement without creating inventory', async () => {
    const f = setup();
    expect(
      await f.service.updateMaterial(
        actor,
        materialId,
        { name: 'Renamed', status: 'INACTIVE' },
        {},
      ),
    ).toMatchObject({
      name: 'Renamed',
      status: 'INACTIVE',
      onHandQuantity: '0',
      inUseQuantity: '0',
    });
    expect(f.headers.size).toBe(0);
    expect(f.balances.size).toBe(0);
  });
  it('creates zero-balance materials with derived summaries', async () => {
    const f = setup();
    expect(
      await f.service.createMaterial(
        actor,
        {
          sku: 'TEST-01',
          name: 'Test',
          kind: 'CONSUMABLE',
          unitId: f.material.unitId,
          lowStockThreshold: '0',
        },
        {},
      ),
    ).toMatchObject({
      onHandQuantity: '0',
      inUseQuantity: '0',
      balances: [],
      stockState: 'OUT_OF_STOCK',
    });
  });
  it('combines repeated issues and returns across both in one action', async () => {
    const f = setup('REUSABLE');
    await f.stockIn();
    await f.issue('2', 'ROOM');
    await f.issue('3', 'ROOM');
    expect(f.balances.size).toBe(2);
    expect(f.balances.get(f.loc('ROOM').id)?.quantity.toString()).toBe('5');
    await f.close('RETURN_TO_STOCK', '4', 'ROOM');
    expect(await f.service.getMaterial(materialId)).toMatchObject({
      onHandQuantity: '9',
      inUseQuantity: '1',
      balances: expect.arrayContaining([
        expect.objectContaining({
          quantity: '1',
          location: expect.objectContaining({ type: 'ROOM' }) as unknown,
        }),
      ]) as unknown,
    });
    expect(f.headers.size).toBe(4);
  });
  it('issues, consumes six, and returns four with zero balances retained internally', async () => {
    const f = setup();
    await f.stockIn();
    await f.issue();
    await f.close('CONSUME', '6');
    await f.close('RETURN_TO_STOCK', '4');
    expect(await f.service.getMaterial(materialId)).toMatchObject({
      onHandQuantity: '4',
      inUseQuantity: '0',
      stockState: 'LOW_STOCK',
    });
    expect(f.balances.get(f.loc('GENERAL_USE').id)?.quantity.toString()).toBe(
      '0',
    );
    await expect(f.close('CONSUME', '0.001')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it('tracks room, laundry, maintenance, return, disposal and replacement independently', async () => {
    const f = setup('REUSABLE');
    await f.stockIn('20');
    await f.issue('5', 'ROOM');
    await f.post({
      type: 'TRANSFER',
      sourceLocationId: f.loc('ROOM').id,
      destinationLocationId: f.loc('LAUNDRY').id,
      lines: [{ materialId, quantity: '5' }],
    });
    await f.issue('5', 'ROOM');
    await f.post({
      type: 'TRANSFER',
      sourceLocationId: f.loc('LAUNDRY').id,
      destinationLocationId: f.loc('MAINTENANCE').id,
      lines: [{ materialId, quantity: '2' }],
    });
    await f.close('RETURN_TO_STOCK', '3', 'LAUNDRY');
    await f.close('DISPOSE', '2', 'MAINTENANCE');
    expect(await f.service.getMaterial(materialId)).toMatchObject({
      onHandQuantity: '13',
      inUseQuantity: '5',
    });
  });
  it.each(['TRANSFER', 'RETURN_TO_STOCK', 'CONSUME', 'DISPOSE'] as const)(
    'rejects %s exceeding available balance without history or balance changes',
    async (type) => {
      const f = setup(type === 'CONSUME' ? 'CONSUMABLE' : 'REUSABLE');
      await f.stockIn('2');
      await f.issue('2');
      await expect(
        f.post({
          type,
          sourceLocationId: f.loc('GENERAL_USE').id,
          destinationLocationId:
            type === 'TRANSFER' ? f.loc('LAUNDRY').id : undefined,
          reason: 'Damaged',
          lines: [{ materialId, quantity: '2.001' }],
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(f.headers.size).toBe(2);
      expect(f.balances.get(f.loc('GENERAL_USE').id)?.quantity.toString()).toBe(
        '2',
      );
    },
  );
  it('rejects insufficient stock, inactive materials, and deactivation with stock', async () => {
    const f = setup();
    await f.stockIn('1');
    await expect(f.issue('1.001')).rejects.toBeInstanceOf(ConflictException);
    await expect(
      f.service.updateMaterial(actor, materialId, { status: 'INACTIVE' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    f.material.status = 'INACTIVE';
    await expect(f.issue('1')).rejects.toBeInstanceOf(ConflictException);
  });
  it('rejects reusable consumption, consumable processing and consumable transfers', async () => {
    const f = setup('REUSABLE');
    await f.stockIn();
    await f.issue();
    await expect(f.close('CONSUME', '1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const c = setup();
    await c.stockIn();
    await expect(c.issue('1', 'LAUNDRY')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(c.issue('1', 'MAINTENANCE')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it('validates missing locations, same location, task existence and room context', async () => {
    const f = setup();
    await f.stockIn();
    await expect(
      f.post({
        type: 'ISSUE',
        destinationLocationId: randomUUID(),
        lines: [{ materialId, quantity: '1' }],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      f.post({
        type: 'ISSUE',
        destinationLocationId: f.loc('STOCKROOM').id,
        lines: [{ materialId, quantity: '1' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    f.db.housekeepingTask.findUnique.mockResolvedValueOnce(null);
    await expect(f.issue('1', 'ROOM', taskId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    f.db.housekeepingTask.findUnique.mockResolvedValueOnce({
      id: taskId,
      status: 'IN_PROGRESS',
      accommodationUnitId: randomUUID(),
    });
    await expect(f.issue('1', 'ROOM', taskId)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it.each(['COMPLETED', 'CANCELLED'])(
    'rejects new task operations for %s tasks',
    async (status) => {
      const f = setup();
      await f.stockIn();
      f.db.housekeepingTask.findUnique.mockResolvedValue({
        id: taskId,
        status,
        accommodationUnitId: roomId,
      });
      await expect(f.issue('1', 'ROOM', taskId)).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );
  it('combines task allocations, reserves responsibility, and releases processing transfers', async () => {
    const f = setup('REUSABLE');
    await f.stockIn();
    await f.issue('2', 'ROOM', taskId);
    await f.issue('3', 'ROOM', taskId);
    expect(f.allocations.size).toBe(1);
    expect([...f.allocations.values()][0].quantity.toString()).toBe('5');
    expect(
      (await f.service.getMaterial(materialId)).balances.find(
        (balance) => balance.location.type === 'ROOM',
      )?.availableQuantity,
    ).toBe('0');
    await expect(
      f.close('RETURN_TO_STOCK', '1', 'ROOM'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      f.close('RETURN_TO_STOCK', '1', 'ROOM', randomUUID()),
    ).rejects.toBeInstanceOf(ConflictException);
    await f.post({
      type: 'TRANSFER',
      housekeepingTaskId: taskId,
      sourceLocationId: f.loc('ROOM').id,
      destinationLocationId: f.loc('LAUNDRY').id,
      lines: [{ materialId, quantity: '2' }],
    });
    expect([...f.allocations.values()][0].quantity.toString()).toBe('3');
    expect(
      [...f.allocations.values()].filter(
        (item) => item.locationId === f.loc('LAUNDRY').id,
      ),
    ).toHaveLength(0);
  });
  it('requires disposal and adjustment reasons for direct service callers', async () => {
    const f = setup();
    for (const type of ['DISPOSE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'] as const)
      await expect(
        f.post({
          type,
          sourceLocationId:
            type === 'DISPOSE' ? f.loc('GENERAL_USE').id : undefined,
          lines: [{ materialId, quantity: '1' }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('replays identical intent and rejects changed amount, actor, destination and reason', async () => {
    const f = setup();
    await f.stockIn();
    const key = randomUUID();
    const input = {
      type: 'ISSUE' as const,
      idempotencyKey: key,
      destinationLocationId: f.loc('GENERAL_USE').id,
      lines: [{ materialId, quantity: '2' }],
    };
    const first = await f.post(input);
    expect(
      (await f.post({ ...input, lines: [{ materialId, quantity: '2.000' }] }))
        .id,
    ).toBe(first.id);
    for (const changed of [
      { ...input, reason: 'changed' },
      { ...input, destinationLocationId: f.loc('ROOM').id },
      { ...input, lines: [{ materialId, quantity: '3' }] },
    ])
      await expect(f.post(changed)).rejects.toBeInstanceOf(ConflictException);
    await expect(
      f.service.createMovement({ sub: randomUUID() } as never, input, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.headers.size).toBe(2);
  });
  it('preserves historical location labels after current room changes', async () => {
    const f = setup('REUSABLE');
    await f.stockIn();
    const issued = await f.issue('2', 'ROOM');
    f.loc('ROOM').name = 'Renamed';
    expect(
      (await f.service.getMovement(issued.id)).lines[0].destinationLocation
        ?.name,
    ).toBe('Room 1');
  });
  it('keeps on-hand snapshots unchanged for consumption and transfers', async () => {
    const f = setup();
    await f.stockIn();
    await f.issue('2');
    const consumed = await f.close('CONSUME', '0.5');
    expect(consumed.lines[0]).toMatchObject({
      beforeQuantity: '8',
      afterQuantity: '8',
      beforeInUseQuantity: '2',
      afterInUseQuantity: '1.5',
    });
  });
  it('rolls back all balances and allocations when history persistence fails', async () => {
    const f = setup();
    await f.stockIn();
    f.db.housekeepingMaterialMovement.create.mockRejectedValueOnce(
      new Error('write failure'),
    );
    await expect(f.issue('2', 'ROOM', taskId)).rejects.toThrow('write failure');
    expect(f.balances.get(f.loc('STOCKROOM').id)?.quantity.toString()).toBe(
      '10',
    );
    expect(f.allocations.size).toBe(0);
    expect(f.headers.size).toBe(1);
  });
  it('locks rooms before tasks and materials before changing shared balances', async () => {
    const f = setup();
    await f.stockIn();
    f.db.$queryRaw.mockClear();
    await f.issue('2', 'ROOM', taskId);
    const queries = f.db.$queryRaw.mock.calls.map(
      (call: unknown[]) => (call[0] as Prisma.Sql).text,
    );
    expect(queries[0]).toContain('pg_advisory_xact_lock');
    expect(queries.at(-1)).toContain('housekeeping_materials');
  });
});
describe('housekeeping movement validation', () => {
  const parse = (input: unknown) =>
    CreateHousekeepingMaterialMovementDto.schema.safeParse(input).success;
  const base = {
    type: 'ISSUE',
    idempotencyKey: randomUUID(),
    destinationLocationId: randomUUID(),
    lines: [{ materialId, quantity: '1' }],
  };
  it('requires source/destination identifiers and rejects retired holding commands', () => {
    expect(parse(base)).toBe(true);
    expect(parse({ ...base, destinationLocationId: undefined })).toBe(false);
    expect(
      parse({ ...base, type: 'CONSUME', destinationLocationId: undefined }),
    ).toBe(false);
    expect(
      parse({
        ...base,
        type: 'CONSUME',
        destinationLocationId: undefined,
        sourceLocationId: randomUUID(),
      }),
    ).toBe(true);
    expect(parse({ ...base, sourceHoldingId: randomUUID() })).toBe(false);
    expect(
      parse({
        ...base,
        lines: [{ ...base.lines[0], sourceHoldingId: randomUUID() }],
      }),
    ).toBe(false);
    expect(parse({ ...base, destination: { location: 'ROOM' } })).toBe(false);
  });
  it('rejects duplicate materials, nonpositive/overprecision quantities and disposal without reason', () => {
    expect(parse({ ...base, lines: [...base.lines, ...base.lines] })).toBe(
      false,
    );
    for (const quantity of ['0', '-1', '0.0001', '100000000000'])
      expect(parse({ ...base, lines: [{ materialId, quantity }] })).toBe(false);
    expect(
      parse({
        ...base,
        type: 'DISPOSE',
        destinationLocationId: undefined,
        sourceLocationId: randomUUID(),
      }),
    ).toBe(false);
  });
});
describe('housekeeping movement creator-name filtering', () => {
  const list = async (input: {
    createdByName?: string;
    housekeepingTaskId?: string;
  }) => {
    let capturedWhere:
      Prisma.HousekeepingMaterialMovementWhereInput | undefined;
    const findMany = jest
      .fn()
      .mockImplementation(
        (args: { where: Prisma.HousekeepingMaterialMovementWhereInput }) => {
          capturedWhere = args.where;
          return Promise.resolve([]);
        },
      );
    const count = jest.fn().mockResolvedValue(0);
    const db = {
      housekeepingMaterialMovement: { findMany, count },
      $transaction: jest
        .fn()
        .mockImplementation((operations: Promise<unknown>[]) =>
          Promise.all(operations),
        ),
    };
    const service = new HousekeepingInventoryService(
      db as never,
      { record: jest.fn() } as never,
    );
    const query = ListHousekeepingMaterialMovementsQueryDto.schema.parse(input);

    await service.listMovements(query);

    if (!capturedWhere) throw new Error('Movement query was not captured');
    return capturedWhere;
  };

  it('matches first names case-insensitively', async () => {
    const where = await list({ createdByName: 'juan' });
    expect(where.createdBy).toEqual({
      AND: [
        {
          OR: [
            { firstName: { contains: 'juan', mode: 'insensitive' } },
            { lastName: { contains: 'juan', mode: 'insensitive' } },
          ],
        },
      ],
    });
  });

  it('matches every word against either first or last name for last and full names', async () => {
    const lastNameWhere = await list({ createdByName: 'Dela Cruz' });
    expect((lastNameWhere.createdBy as { AND: unknown[] }).AND).toEqual([
      {
        OR: [
          { firstName: { contains: 'Dela', mode: 'insensitive' } },
          { lastName: { contains: 'Dela', mode: 'insensitive' } },
        ],
      },
      {
        OR: [
          { firstName: { contains: 'Cruz', mode: 'insensitive' } },
          { lastName: { contains: 'Cruz', mode: 'insensitive' } },
        ],
      },
    ]);
    const where = await list({ createdByName: 'Juan Dela Cruz' });
    expect((where.createdBy as { AND: unknown[] }).AND).toHaveLength(3);
  });

  it('trims valid names and rejects empty or oversized values', () => {
    expect(
      ListHousekeepingMaterialMovementsQueryDto.schema.parse({
        createdByName: '  Juan  ',
      }).createdByName,
    ).toBe('Juan');
    expect(
      ListHousekeepingMaterialMovementsQueryDto.schema.safeParse({
        createdByName: '   ',
      }).success,
    ).toBe(false);
    expect(
      ListHousekeepingMaterialMovementsQueryDto.schema.safeParse({
        createdByName: 'x'.repeat(151),
      }).success,
    ).toBe(false);
  });

  it('combines creator-name and housekeeping-task filters', async () => {
    const where = await list({
      housekeepingTaskId: taskId,
      createdByName: 'Juan Dela Cruz',
    });
    expect(where.housekeepingTaskId).toBe(taskId);
    const creator = where.createdBy as { AND: unknown[] };
    expect(Array.isArray(creator.AND)).toBe(true);
  });
});
