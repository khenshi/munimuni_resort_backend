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
const now = new Date('2026-10-17T08:00:00.000Z');

type Holding = {
  id: string;
  materialId: string;
  originMovementId: string;
  quantity: Prisma.Decimal;
  location: 'ROOM' | 'LAUNDRY' | 'MAINTENANCE' | 'GENERAL_USE';
  accommodationUnitId: string | null;
  housekeepingTaskId: string | null;
};
type Header = {
  id: string;
  type: string;
  housekeepingTaskId: string | null;
  sourceMovementId: string | null;
  reference: string | null;
  reason: string | null;
  idempotencyKey: string;
  idempotencyFingerprint: string;
};
type Line = {
  id: string;
  movementId: string;
  materialId: string;
  quantity: Prisma.Decimal;
  beforeQuantity: Prisma.Decimal;
  afterQuantity: Prisma.Decimal;
  beforeInUseQuantity: Prisma.Decimal;
  afterInUseQuantity: Prisma.Decimal;
  sourceHoldingId: string | null;
  destinationHoldingId: string | null;
};

function setup(kind: 'CONSUMABLE' | 'REUSABLE' = 'CONSUMABLE') {
  const materialUnit = {
    id: 'c63f2b54-69f7-4f4e-bb1a-8db3f0f6fb35',
    code: 'PIECE',
    symbol: 'pc',
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  const material = {
    id: materialId,
    sku: 'TEST-01',
    name: 'Test material',
    description: null,
    kind,
    unitId: materialUnit.id,
    unit: materialUnit,
    lowStockThreshold: new Prisma.Decimal(5),
    onHandQuantity: new Prisma.Decimal(0),
    inUseQuantity: new Prisma.Decimal(0),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
  };
  const holdings = new Map<string, Holding>();
  const headers = new Map<string, Header>();
  const lines: Line[] = [];
  const reference = (holding: Holding) => ({
    id: holding.id,
    originMovementId: holding.originMovementId,
    location: holding.location,
    accommodationUnitId: holding.accommodationUnitId,
    housekeepingTaskId: holding.housekeepingTaskId,
    accommodationUnit: holding.accommodationUnitId
      ? { id: roomId, code: 'ROOM-1', name: 'Room 1' }
      : null,
  });
  const materialView = () => ({
    ...material,
    holdings: [...holdings.values()]
      .filter((h) => h.quantity.gt(0))
      .map((h) => ({ ...h, ...reference(h) })),
  });
  const movementView = (header: Header) => ({
    ...header,
    createdAt: now,
    createdBy: {
      id: 'adf514e7-56c9-4c92-96cb-2a20e066922f',
      firstName: 'House',
      lastName: 'Keeper',
      role: { key: 'HOUSEKEEPING' },
    },
    lines: lines
      .filter((line) => line.movementId === header.id)
      .map((line) => ({
        ...line,
        material,
        sourceHolding: line.sourceHoldingId
          ? reference(holdings.get(line.sourceHoldingId)!)
          : null,
        destinationHolding: line.destinationHoldingId
          ? reference(holdings.get(line.destinationHoldingId)!)
          : null,
      })),
  });
  const db = {
    housekeepingMaterialUnit: {
      findUnique: jest.fn().mockResolvedValue(materialUnit),
    },
    housekeepingMaterial: {
      create: jest.fn().mockImplementation(() => materialView()),
      findUnique: jest.fn().mockImplementation(() => materialView()),
      findMany: jest.fn().mockImplementation(() => [materialView()]),
      count: jest.fn().mockResolvedValue(1),
      update: jest
        .fn()
        .mockImplementation(({ data }: { data: Partial<typeof material> }) => {
          Object.assign(material, data);
          return materialView();
        }),
    },
    housekeepingMaterialHolding: {
      findMany: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
          [...holdings.values()].filter((h) => where.id.in.includes(h.id)),
        ),
      create: jest
        .fn()
        .mockImplementation(({ data }: { data: Omit<Holding, 'id'> }) => {
          const holding = { id: randomUUID(), ...data };
          holdings.set(holding.id, holding);
          return holding;
        }),
      update: jest
        .fn()
        .mockImplementation(
          ({
            where,
            data,
          }: {
            where: { id: string };
            data: Partial<Holding>;
          }) => {
            Object.assign(holdings.get(where.id)!, data);
            return holdings.get(where.id);
          },
        ),
    },
    housekeepingMaterialMovement: {
      create: jest
        .fn()
        .mockImplementation(({ data }: { data: Omit<Header, 'id'> }) => {
          const header = { id: randomUUID(), ...data };
          headers.set(header.id, header);
          return header;
        }),
      findUnique: jest
        .fn()
        .mockImplementation(
          ({ where }: { where: { idempotencyKey: string } }) =>
            [...headers.values()].find(
              (h) => h.idempotencyKey === where.idempotencyKey,
            ) ?? null,
        ),
      findUniqueOrThrow: jest
        .fn()
        .mockImplementation(({ where }: { where: { id: string } }) =>
          movementView(headers.get(where.id)!),
        ),
    },
    housekeepingMaterialMovementLine: {
      create: jest
        .fn()
        .mockImplementation(({ data }: { data: Omit<Line, 'id'> }) => {
          lines.push({ id: randomUUID(), ...data });
        }),
    },
    housekeepingTask: {
      findUnique: jest.fn().mockResolvedValue({
        id: taskId,
        accommodationUnitId: roomId,
        status: 'IN_PROGRESS',
      }),
    },
    accommodationUnit: {
      findUnique: jest.fn().mockResolvedValue({ id: roomId }),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation((callback: (tx: typeof db) => unknown) =>
    callback(db),
  );
  const audit = { record: jest.fn() };
  const service = new HousekeepingInventoryService(db as never, audit as never);
  const post = (
    dto: Omit<CreateHousekeepingMaterialMovementDto, 'idempotencyKey'> & {
      idempotencyKey?: string;
    },
  ) =>
    service.createMovement(
      actor,
      { ...dto, idempotencyKey: dto.idempotencyKey ?? randomUUID() },
      {},
    );
  const stockIn = (quantity = '10') =>
    post({ type: 'STOCK_IN', lines: [{ materialId, quantity }] });
  const issue = (
    quantity = '10',
    destination: CreateHousekeepingMaterialMovementDto['destination'] = {
      location: 'GENERAL_USE',
    },
  ) => post({ type: 'ISSUE', destination, lines: [{ materialId, quantity }] });
  const close = (
    type: 'CONSUME' | 'RETURN_TO_STOCK' | 'DISPOSE',
    sourceHoldingId: string,
    quantity: string,
  ) =>
    post({
      type,
      reason: type === 'DISPOSE' ? 'Damaged' : undefined,
      lines: [{ materialId, quantity, sourceHoldingId }],
    });
  const reconcile = () =>
    expect(material.inUseQuantity.toString()).toBe(
      [...holdings.values()]
        .reduce((sum, h) => sum.add(h.quantity), new Prisma.Decimal(0))
        .toString(),
    );
  return {
    db,
    service,
    audit,
    material,
    holdings,
    headers,
    lines,
    post,
    stockIn,
    issue,
    close,
    reconcile,
  };
}

describe('HousekeepingInventoryService', () => {
  it('creates zero-balance materials with no holdings', async () => {
    const { service } = setup();
    const result = await service.createMaterial(
      actor,
      {
        sku: 'TEST-01',
        name: 'Test',
        kind: 'CONSUMABLE',
        unitId: 'c63f2b54-69f7-4f4e-bb1a-8db3f0f6fb35',
        lowStockThreshold: '0',
      },
      {},
    );
    expect(result).toMatchObject({
      onHandQuantity: '0',
      inUseQuantity: '0',
      holdings: [],
      stockState: 'OUT_OF_STOCK',
    });
  });

  it('issues, consumes six, and returns four from the same consumable holding', async () => {
    const f = setup();
    await f.stockIn();
    const issued = await f.issue();
    const sourceHoldingId = issued.lines[0].destinationHolding!.id;
    expect(issued.lines[0]).toMatchObject({
      beforeQuantity: '10',
      afterQuantity: '0',
      beforeInUseQuantity: '0',
      afterInUseQuantity: '10',
    });
    await f.close('CONSUME', sourceHoldingId, '6');
    f.reconcile();
    const returned = await f.close('RETURN_TO_STOCK', sourceHoldingId, '4');
    f.reconcile();
    expect(returned.sourceMovementId).toBe(issued.id);
    expect(await f.service.getMaterial(materialId)).toMatchObject({
      onHandQuantity: '4',
      inUseQuantity: '0',
      holdings: [],
      stockState: 'LOW_STOCK',
    });
    await expect(
      f.close('CONSUME', sourceHoldingId, '0.001'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.lines).toHaveLength(4);
  });

  it('tracks room to laundry to maintenance and replacement issues independently', async () => {
    const f = setup('REUSABLE');
    await f.stockIn('20');
    const issue = await f.post({
      type: 'ISSUE',
      destination: { location: 'ROOM' },
      housekeepingTaskId: taskId,
      lines: [{ materialId, quantity: '5' }],
    });
    expect(issue.lines[0].destinationHolding).toMatchObject({
      location: 'ROOM',
      accommodationUnitId: roomId,
      housekeepingTaskId: taskId,
    });
    const laundry = await f.post({
      type: 'TRANSFER',
      destination: { location: 'LAUNDRY' },
      lines: [
        {
          materialId,
          quantity: '5',
          sourceHoldingId: issue.lines[0].destinationHolding!.id,
        },
      ],
    });
    expect(laundry.lines[0].destinationHolding).toMatchObject({
      location: 'LAUNDRY',
      housekeepingTaskId: null,
    });
    f.reconcile();
    await f.issue('5', { location: 'ROOM', accommodationUnitId: roomId });
    f.reconcile();
    const maintenance = await f.post({
      type: 'TRANSFER',
      destination: { location: 'MAINTENANCE' },
      lines: [
        {
          materialId,
          quantity: '2',
          sourceHoldingId: laundry.lines[0].destinationHolding!.id,
        },
      ],
    });
    f.reconcile();
    await f.close(
      'RETURN_TO_STOCK',
      laundry.lines[0].destinationHolding!.id,
      '3',
    );
    await f.close('DISPOSE', maintenance.lines[0].destinationHolding!.id, '2');
    f.reconcile();
    expect(await f.service.getMaterial(materialId)).toMatchObject({
      onHandQuantity: '13',
      inUseQuantity: '5',
      holdings: [expect.objectContaining({ location: 'ROOM', quantity: '5' })],
    });
    expect(f.db.housekeepingTask.findUnique).toHaveBeenCalledTimes(1);
  });

  it.each(['TRANSFER', 'RETURN_TO_STOCK', 'CONSUME', 'DISPOSE'] as const)(
    'rejects %s exceeding an outstanding holding',
    async (type) => {
      const f = setup(type === 'CONSUME' ? 'CONSUMABLE' : 'REUSABLE');
      await f.stockIn('2');
      const issued = await f.issue('2');
      await expect(
        f.post({
          type,
          destination:
            type === 'TRANSFER' ? { location: 'LAUNDRY' } : undefined,
          reason: 'Damaged',
          lines: [
            {
              materialId,
              quantity: '2.001',
              sourceHoldingId: issued.lines[0].destinationHolding!.id,
            },
          ],
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(f.lines).toHaveLength(2);
      f.reconcile();
    },
  );

  it('rejects insufficient stock without posting a movement', async () => {
    const f = setup();
    await f.stockIn('1');
    await expect(f.issue('1.001')).rejects.toBeInstanceOf(ConflictException);
    expect(f.lines).toHaveLength(1);
    f.reconcile();
  });

  it('rejects reusable consumption and consumable processing destinations', async () => {
    const reusable = setup('REUSABLE');
    await reusable.stockIn();
    const issued = await reusable.issue();
    await expect(
      reusable.close('CONSUME', issued.lines[0].destinationHolding!.id, '1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    const consumable = setup();
    await consumable.stockIn();
    await expect(
      consumable.issue('1', { location: 'LAUNDRY' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      consumable.issue('1', { location: 'MAINTENANCE' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects missing source holdings, wrong material, and wrong issue lineage', async () => {
    const f = setup();
    await f.stockIn();
    const issued = await f.issue();
    const id = issued.lines[0].destinationHolding!.id;
    await expect(f.close('CONSUME', randomUUID(), '1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      f.post({
        type: 'CONSUME',
        sourceMovementId: randomUUID(),
        lines: [{ materialId, quantity: '1', sourceHoldingId: id }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    f.holdings.get(id)!.materialId = randomUUID();
    await expect(f.close('CONSUME', id, '1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('validates task and room context while allowing no task', async () => {
    const f = setup('REUSABLE');
    await f.stockIn();
    await f.issue('1', { location: 'ROOM', accommodationUnitId: roomId });
    await expect(
      f.post({
        type: 'ISSUE',
        housekeepingTaskId: taskId,
        destination: { location: 'ROOM', accommodationUnitId: randomUUID() },
        lines: [{ materialId, quantity: '1' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    f.db.housekeepingTask.findUnique.mockResolvedValueOnce(null);
    await expect(
      f.post({
        type: 'ISSUE',
        housekeepingTaskId: taskId,
        destination: { location: 'ROOM' },
        lines: [{ materialId, quantity: '1' }],
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    f.db.accommodationUnit.findUnique.mockResolvedValueOnce(null);
    await expect(
      f.issue('1', { location: 'ROOM', accommodationUnitId: randomUUID() }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('validates a processing transfer task against the source room and a room transfer task against the destination', async () => {
    const f = setup('REUSABLE');
    await f.stockIn();
    const issued = await f.issue('2', {
      location: 'ROOM',
      accommodationUnitId: roomId,
    });
    const sourceHoldingId = issued.lines[0].destinationHolding!.id;
    const otherRoomId = randomUUID();
    f.db.housekeepingTask.findUnique.mockResolvedValue({
      id: taskId,
      accommodationUnitId: otherRoomId,
      status: 'IN_PROGRESS',
    });
    await expect(
      f.post({
        type: 'TRANSFER',
        housekeepingTaskId: taskId,
        destination: { location: 'LAUNDRY' },
        lines: [{ materialId, quantity: '1', sourceHoldingId }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(f.lines).toHaveLength(2);
    const moved = await f.post({
      type: 'TRANSFER',
      housekeepingTaskId: taskId,
      destination: { location: 'ROOM', accommodationUnitId: otherRoomId },
      lines: [{ materialId, quantity: '1', sourceHoldingId }],
    });
    expect(moved.lines[0].destinationHolding).toMatchObject({
      location: 'ROOM',
      accommodationUnitId: otherRoomId,
      housekeepingTaskId: taskId,
    });
    f.reconcile();
  });

  it('does not attach processing holdings to the housekeeping task', async () => {
    const f = setup('REUSABLE');
    await f.stockIn();
    const issued = await f.issue('2', {
      location: 'ROOM',
      accommodationUnitId: roomId,
    });
    const sourceHoldingId = issued.lines[0].destinationHolding!.id;

    const moved = await f.post({
      type: 'TRANSFER',
      housekeepingTaskId: taskId,
      destination: { location: 'LAUNDRY' },
      lines: [{ materialId, quantity: '1', sourceHoldingId }],
    });

    expect(moved.lines[0].destinationHolding).toMatchObject({
      location: 'LAUNDRY',
      housekeepingTaskId: null,
    });
  });

  it('rejects issuing new material against a completed or cancelled task', async () => {
    const f = setup();
    await f.stockIn();
    for (const status of ['COMPLETED', 'CANCELLED'] as const) {
      f.db.housekeepingTask.findUnique.mockResolvedValueOnce({
        id: taskId,
        accommodationUnitId: roomId,
        status,
      });
      await expect(
        f.post({
          type: 'ISSUE',
          housekeepingTaskId: taskId,
          destination: { location: 'ROOM', accommodationUnitId: roomId },
          lines: [{ materialId, quantity: '1' }],
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    }
  });

  it('rejects inactive material operations and deactivation with either balance', async () => {
    const f = setup();
    await f.stockIn();
    await expect(
      f.service.updateMaterial(actor, materialId, { status: 'INACTIVE' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    const issued = await f.issue();
    await expect(
      f.service.updateMaterial(actor, materialId, { status: 'INACTIVE' }, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    f.material.status = 'INACTIVE';
    await expect(
      f.close('RETURN_TO_STOCK', issued.lines[0].destinationHolding!.id, '1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('requires disposal and adjustment reasons even for direct service callers', async () => {
    const f = setup();
    await expect(
      f.post({ type: 'ADJUSTMENT_IN', lines: [{ materialId, quantity: '1' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns the original result for identical retries and rejects changed intent', async () => {
    const f = setup();
    await f.stockIn();
    const dto = {
      type: 'ISSUE' as const,
      destination: { location: 'GENERAL_USE' as const },
      idempotencyKey: randomUUID(),
      lines: [{ materialId, quantity: '1.000' }],
    };
    const first = await f.post(dto);
    expect(
      await f.post({ ...dto, lines: [{ materialId, quantity: '1' }] }),
    ).toEqual(first);
    await expect(
      f.post({
        ...dto,
        destination: { location: 'ROOM', accommodationUnitId: roomId },
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      f.post({ ...dto, lines: [{ materialId, quantity: '2' }] }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.lines).toHaveLength(2);
    f.reconcile();
  });

  it('keeps both on-hand snapshots unchanged for transfers and consumption', async () => {
    const f = setup();
    await f.stockIn();
    const issued = await f.issue('2');
    const consumed = await f.close(
      'CONSUME',
      issued.lines[0].destinationHolding!.id,
      '0.5',
    );
    expect(consumed.lines[0]).toMatchObject({
      beforeQuantity: '8',
      afterQuantity: '8',
      beforeInUseQuantity: '2',
      afterInUseQuantity: '1.5',
    });
    f.reconcile();
    expect(
      (f.audit.record.mock.calls.at(-1) as unknown[] | undefined)?.[0],
    ).toMatchObject({
      details: {
        lines: [{ beforeInUseQuantity: '2', afterInUseQuantity: '1.5' }],
      },
    });
  });
});

describe('housekeeping movement validation', () => {
  const parse = (input: unknown) =>
    CreateHousekeepingMaterialMovementDto.schema.safeParse(input).success;
  const base = {
    type: 'ISSUE',
    idempotencyKey: randomUUID(),
    lines: [{ materialId, quantity: '1' }],
  };
  it('requires a valid destination and source shape for the operation', () => {
    expect(parse(base)).toBe(false);
    expect(parse({ ...base, destination: { location: 'ROOM' } })).toBe(false);
    expect(
      parse({
        ...base,
        destination: { location: 'GENERAL_USE', accommodationUnitId: roomId },
      }),
    ).toBe(false);
    expect(
      parse({
        ...base,
        destination: { location: 'ROOM' },
        housekeepingTaskId: taskId,
      }),
    ).toBe(true);
    expect(parse({ ...base, type: 'CONSUME' })).toBe(false);
    expect(
      parse({
        ...base,
        type: 'CONSUME',
        lines: [{ materialId, quantity: '1', sourceHoldingId: randomUUID() }],
      }),
    ).toBe(true);
    expect(
      parse({
        ...base,
        type: 'STOCK_IN',
        lines: [{ materialId, quantity: '1', sourceHoldingId: randomUUID() }],
      }),
    ).toBe(false);
  });
  it('rejects duplicate materials, nonpositive/overprecision quantities and disposal without a reason', () => {
    expect(
      parse({
        ...base,
        type: 'STOCK_IN',
        lines: [...base.lines, ...base.lines],
      }),
    ).toBe(false);
    for (const quantity of ['0', '-1', '0.0001'])
      expect(
        parse({ ...base, type: 'STOCK_IN', lines: [{ materialId, quantity }] }),
      ).toBe(false);
    expect(
      parse({
        ...base,
        type: 'DISPOSE',
        lines: [{ materialId, quantity: '1', sourceHoldingId: randomUUID() }],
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
      is: {
        AND: [
          {
            OR: [
              { firstName: { contains: 'juan', mode: 'insensitive' } },
              { lastName: { contains: 'juan', mode: 'insensitive' } },
            ],
          },
        ],
      },
    });
  });

  it('matches every word against either first or last name for last and full names', async () => {
    const lastNameWhere = await list({ createdByName: 'Dela Cruz' });
    expect(
      (lastNameWhere.createdBy as { is: { AND: unknown[] } }).is.AND,
    ).toEqual([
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
    expect((where.createdBy as { is: { AND: unknown[] } }).is.AND).toHaveLength(
      3,
    );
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
    const creator = where.createdBy as { is: { AND: unknown[] } };
    expect(Array.isArray(creator.is.AND)).toBe(true);
  });
});
