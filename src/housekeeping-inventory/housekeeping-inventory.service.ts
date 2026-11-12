import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateHousekeepingMaterialDto,
  CreateHousekeepingMaterialUnitDto,
  CreateHousekeepingMaterialMovementDto,
  HousekeepingMaterialListResponseDto,
  HousekeepingMaterialBalanceListResponseDto,
  HousekeepingMaterialMovementListResponseDto,
  HousekeepingMaterialMovementResponseDto,
  HousekeepingMaterialResponseDto,
  HousekeepingMaterialUnitListResponseDto,
  HousekeepingMaterialUnitResponseDto,
  ListHousekeepingMaterialMovementsQueryDto,
  ListHousekeepingMaterialBalancesQueryDto,
  ListHousekeepingMaterialsQueryDto,
  ListHousekeepingMaterialUnitsQueryDto,
  MaterialLocation,
  ListInventoryLocationsQueryDto,
  InventoryLocationListResponseDto,
  UpdateHousekeepingMaterialDto,
  UpdateHousekeepingMaterialUnitDto,
} from './dto/housekeeping-inventory.dto';

const materialUnitSelect = {
  id: true,
  code: true,
  symbol: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.HousekeepingMaterialUnitSelect;

export const inventoryLocationSelect = {
  id: true,
  type: true,
  name: true,
  accommodationUnitId: true,
  accommodationUnit: { select: { id: true, code: true, name: true } },
} satisfies Prisma.HousekeepingInventoryLocationSelect;
const balanceSelect = {
  id: true,
  materialId: true,
  quantity: true,
  locationId: true,
  location: { select: inventoryLocationSelect },
} satisfies Prisma.HousekeepingMaterialBalanceSelect;
type LocationRecord = Prisma.HousekeepingInventoryLocationGetPayload<{
  select: typeof inventoryLocationSelect;
}>;
type BalanceRecord = Prisma.HousekeepingMaterialBalanceGetPayload<{
  select: typeof balanceSelect;
}>;
const materialSelect = {
  id: true,
  sku: true,
  name: true,
  description: true,
  kind: true,
  purpose: true,
  unitId: true,
  unit: { select: materialUnitSelect },
  lowStockThreshold: true,
  balances: { where: { quantity: { gt: 0 } }, select: balanceSelect },
  taskAllocations: {
    where: { quantity: { gt: 0 } },
    select: { locationId: true, quantity: true },
  },
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.HousekeepingMaterialSelect;
type MaterialRecord = Prisma.HousekeepingMaterialGetPayload<{
  select: typeof materialSelect;
}>;
type MaterialUnitRecord = Prisma.HousekeepingMaterialUnitGetPayload<{
  select: typeof materialUnitSelect;
}>;

type MovementCreationOptions = {
  allocateToTask?: boolean;
  sourceAllocationId?: string;
};

const movementSelect = {
  id: true,
  type: true,
  housekeepingTaskId: true,
  reservationId: true,
  reference: true,
  reason: true,
  createdBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { key: true } },
    },
  },
  lines: {
    orderBy: { id: 'asc' as const },
    select: {
      id: true,
      quantity: true,
      beforeQuantity: true,
      afterQuantity: true,
      beforeInUseQuantity: true,
      afterInUseQuantity: true,
      sourceLocationSnapshot: true,
      destinationLocationSnapshot: true,
      material: {
        select: {
          id: true,
          sku: true,
          name: true,
          kind: true,
          purpose: true,
          unit: { select: materialUnitSelect },
        },
      },
    },
  },
  createdAt: true,
} satisfies Prisma.HousekeepingMaterialMovementSelect;
type MovementRecord = Prisma.HousekeepingMaterialMovementGetPayload<{
  select: typeof movementSelect;
}>;

@Injectable()
export class HousekeepingInventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listMaterialUnits(
    query: ListHousekeepingMaterialUnitsQueryDto,
  ): Promise<HousekeepingMaterialUnitListResponseDto> {
    const where: Prisma.HousekeepingMaterialUnitWhereInput = {
      isActive: query.isActive,
      OR: query.search
        ? [{ code: { contains: query.search, mode: 'insensitive' } }]
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.housekeepingMaterialUnit.findMany({
        where,
        select: materialUnitSelect,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.housekeepingMaterialUnit.count({ where }),
    ]);
    return {
      data: records.map((record) => this.toMaterialUnitResponse(record)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getMaterialUnit(
    id: string,
  ): Promise<HousekeepingMaterialUnitResponseDto> {
    const record = await this.prisma.housekeepingMaterialUnit.findUnique({
      where: { id },
      select: materialUnitSelect,
    });
    if (!record) throw new NotFoundException('Material unit not found');
    return this.toMaterialUnitResponse(record);
  }

  async createMaterialUnit(
    actor: AccessTokenPayload,
    dto: CreateHousekeepingMaterialUnitDto,
    context: SessionContext,
  ): Promise<HousekeepingMaterialUnitResponseDto> {
    try {
      const record = await this.prisma.$transaction(async (tx) => {
        const created = await tx.housekeepingMaterialUnit.create({
          data: {
            code: dto.code,
            symbol: dto.symbol ?? null,
          },
          select: materialUnitSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'HOUSEKEEPING_MATERIAL_UNIT_CREATED',
            targetType: 'HOUSEKEEPING_MATERIAL_UNIT',
            targetId: created.id,
            details: { after: this.materialUnitSnapshot(created) },
            context,
          },
          tx,
        );
        return created;
      });
      return this.toMaterialUnitResponse(record);
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error, 'Material unit code is already in use');
      throw error;
    }
  }

  async updateMaterialUnit(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateHousekeepingMaterialUnitDto,
    context: SessionContext,
  ): Promise<HousekeepingMaterialUnitResponseDto> {
    const record = await this.prisma.$transaction(async (tx) => {
      const before = await tx.housekeepingMaterialUnit.findUnique({
        where: { id },
        select: materialUnitSelect,
      });
      if (!before) throw new NotFoundException('Material unit not found');
      const after = await tx.housekeepingMaterialUnit.update({
        where: { id },
        data: {
          symbol: dto.symbol,
          isActive: dto.isActive,
        },
        select: materialUnitSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_MATERIAL_UNIT_UPDATED',
          targetType: 'HOUSEKEEPING_MATERIAL_UNIT',
          targetId: id,
          details: {
            before: this.materialUnitSnapshot(before),
            after: this.materialUnitSnapshot(after),
          },
          context,
        },
        tx,
      );
      return after;
    });
    return this.toMaterialUnitResponse(record);
  }

  async createMaterial(
    actor: AccessTokenPayload,
    dto: CreateHousekeepingMaterialDto,
    context: SessionContext,
  ): Promise<HousekeepingMaterialResponseDto> {
    if (dto.purpose === 'LINEN' && dto.kind !== 'REUSABLE')
      throw new BadRequestException('Linen materials must be reusable');
    try {
      const material = await this.prisma.$transaction(async (tx) => {
        const unit = await this.resolveMaterialUnit(tx, dto.unitId);
        const record = await tx.housekeepingMaterial.create({
          data: {
            sku: dto.sku,
            name: dto.name,
            description: dto.description ?? null,
            kind: dto.kind,
            purpose: dto.purpose,
            unitId: unit.id,
            lowStockThreshold: dto.lowStockThreshold,
          },
          select: materialSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'HOUSEKEEPING_MATERIAL_CREATED',
            targetType: 'HOUSEKEEPING_MATERIAL',
            targetId: record.id,
            details: { after: this.materialSnapshot(record) },
            context,
          },
          tx,
        );
        return record;
      });
      return this.toMaterialResponse(material);
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error, 'Material SKU is already in use');
      throw error;
    }
  }

  async listMaterials(
    query: ListHousekeepingMaterialsQueryDto,
  ): Promise<HousekeepingMaterialListResponseDto> {
    const where: Prisma.HousekeepingMaterialWhereInput = {
      kind: query.kind,
      purpose: query.purpose,
      status: query.status,
      OR: query.search
        ? [
            { sku: { contains: query.search, mode: 'insensitive' } },
            { name: { contains: query.search, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.housekeepingMaterial.findMany({
        where,
        select: materialSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...(query.stockState
          ? {}
          : {
              skip: (query.page - 1) * query.limit,
              take: query.limit,
            }),
      }),
      this.prisma.housekeepingMaterial.count({ where }),
    ]);
    const filtered = records
      .map((record) => this.toMaterialResponse(record))
      .filter(
        (record) => !query.stockState || record.stockState === query.stockState,
      );
    const data = query.stockState
      ? filtered.slice((query.page - 1) * query.limit, query.page * query.limit)
      : filtered;
    const filteredTotal = query.stockState ? filtered.length : total;
    return {
      data,
      pagination: {
        page: query.page,
        limit: query.limit,
        total: filteredTotal,
        totalPages: Math.ceil(filteredTotal / query.limit),
      },
    };
  }

  async getMaterial(id: string): Promise<HousekeepingMaterialResponseDto> {
    const record = await this.prisma.housekeepingMaterial.findUnique({
      where: { id },
      select: materialSelect,
    });
    if (!record) throw new NotFoundException('Housekeeping material not found');
    return this.toMaterialResponse(record);
  }

  async updateMaterial(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateHousekeepingMaterialDto,
    context: SessionContext,
  ): Promise<HousekeepingMaterialResponseDto> {
    try {
      const material = await this.prisma.$transaction(async (tx) => {
        await this.lockMaterial(tx, id);
        const before = await tx.housekeepingMaterial.findUnique({
          where: { id },
          select: materialSelect,
        });
        if (!before)
          throw new NotFoundException('Housekeeping material not found');
        if (dto.purpose === 'LINEN' && before.kind !== 'REUSABLE')
          throw new BadRequestException('Linen materials must be reusable');
        if (dto.purpose && dto.purpose !== before.purpose) {
          const [
            movementCount,
            standardCount,
            taskMaterialCount,
            requirementCount,
            inspectionLineCount,
          ] = await Promise.all([
            tx.housekeepingMaterialMovementLine.count({
              where: { materialId: id },
            }),
            tx.accommodationTypeMaterialStandard.count({
              where: { materialId: id },
            }),
            tx.housekeepingTaskTypeMaterial.count({
              where: { materialId: id },
            }),
            tx.housekeepingTaskMaterialRequirement.count({
              where: { materialId: id },
            }),
            tx.reservationRoomMaterialInspectionLine.count({
              where: { materialId: id },
            }),
          ]);
          if (
            movementCount ||
            standardCount ||
            taskMaterialCount ||
            requirementCount ||
            inspectionLineCount
          )
            throw new ConflictException(
              'A material purpose cannot change after the material has been used or configured',
            );
        }
        if (
          dto.status === 'INACTIVE' &&
          before.balances.some((balance) => balance.quantity.gt(0))
        ) {
          throw new ConflictException(
            'Material must have zero available and in-use stock before it can be deactivated',
          );
        }
        const unit = dto.unitId
          ? await this.resolveMaterialUnit(tx, dto.unitId)
          : null;
        if (unit && before.unitId !== unit.id) {
          const [movementCount, standardCount, taskMaterialCount] =
            await Promise.all([
              tx.housekeepingMaterialMovementLine.count({
                where: { materialId: id },
              }),
              tx.accommodationTypeMaterialStandard.count({
                where: { materialId: id },
              }),
              tx.housekeepingTaskTypeMaterial.count({
                where: { materialId: id },
              }),
            ]);
          if (movementCount || standardCount || taskMaterialCount) {
            throw new ConflictException(
              'A material unit cannot change after the material has been used or configured',
            );
          }
        }
        const after = await tx.housekeepingMaterial.update({
          where: { id },
          data: {
            name: dto.name,
            description: dto.description,
            unitId: unit?.id,
            lowStockThreshold: dto.lowStockThreshold,
            purpose: dto.purpose,
            status: dto.status,
          },
          select: materialSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'HOUSEKEEPING_MATERIAL_UPDATED',
            targetType: 'HOUSEKEEPING_MATERIAL',
            targetId: id,
            details: {
              before: this.materialSnapshot(before),
              after: this.materialSnapshot(after),
            },
            context,
          },
          tx,
        );
        return after;
      });
      return this.toMaterialResponse(material);
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Material update conflicts with an existing SKU',
      );
      throw error;
    }
  }

  async listMovements(
    query: ListHousekeepingMaterialMovementsQueryDto,
  ): Promise<HousekeepingMaterialMovementListResponseDto> {
    const locationWhere = {
      type: query.location,
      accommodationUnitId: query.accommodationUnitId,
    };
    const where: Prisma.HousekeepingMaterialMovementWhereInput = {
      type: query.type,
      housekeepingTaskId: query.housekeepingTaskId,
      createdByUserId: query.createdByUserId,
      createdBy: query.createdByName
        ? {
            AND: query.createdByName.split(/\s+/).map((word) => ({
              OR: [
                {
                  firstName: { contains: word, mode: 'insensitive' as const },
                },
                {
                  lastName: { contains: word, mode: 'insensitive' as const },
                },
              ],
            })),
          }
        : undefined,
      createdAt:
        query.from || query.to ? { gte: query.from, lte: query.to } : undefined,
      lines:
        query.materialId ||
        query.locationId ||
        query.location ||
        query.accommodationUnitId
          ? {
              some: {
                materialId: query.materialId,
                OR: [
                  {
                    sourceLocation: { id: query.locationId, ...locationWhere },
                  },
                  {
                    destinationLocation: {
                      id: query.locationId,
                      ...locationWhere,
                    },
                  },
                ],
              },
            }
          : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.housekeepingMaterialMovement.findMany({
        where,
        select: movementSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.housekeepingMaterialMovement.count({ where }),
    ]);
    return {
      data: records.map((record) => this.toMovementResponse(record)),
      pagination: this.pagination(query, total),
    };
  }

  async listLocations(
    query: ListInventoryLocationsQueryDto,
  ): Promise<InventoryLocationListResponseDto> {
    await this.ensureLocations(this.prisma);
    const where = {
      type: query.type,
      accommodationUnitId: query.accommodationUnitId,
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.housekeepingInventoryLocation.findMany({
        where,
        select: inventoryLocationSelect,
        orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.housekeepingInventoryLocation.count({ where }),
    ]);
    return {
      data: data.map((location) => ({
        ...location,
        name: location.accommodationUnit?.name ?? location.name,
      })),
      pagination: this.pagination(query, total),
    };
  }

  async listBalances(
    query: ListHousekeepingMaterialBalancesQueryDto,
  ): Promise<HousekeepingMaterialBalanceListResponseDto> {
    const where: Prisma.HousekeepingMaterialBalanceWhereInput = {
      materialId: query.materialId,
      locationId: query.locationId,
      location: {
        type: query.location,
        accommodationUnitId: query.accommodationUnitId,
      },
      quantity: query.includeZero ? undefined : { gt: 0 },
    };
    const material = {
      id: true,
      sku: true,
      name: true,
      kind: true,
      purpose: true,
      unit: { select: materialUnitSelect },
    } as const;
    const [records, total] = await this.prisma.$transaction([
      this.prisma.housekeepingMaterialBalance.findMany({
        where,
        select: { ...balanceSelect, material: { select: material } },
        orderBy: [
          { location: { name: 'asc' } },
          { material: { name: 'asc' } },
          { id: 'asc' },
        ],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.housekeepingMaterialBalance.count({ where }),
    ]);
    const allocations = records.length
      ? await this.prisma.housekeepingTaskMaterialAllocation.findMany({
          where: {
            OR: records.map((record) => ({
              materialId: record.materialId,
              locationId: record.locationId,
            })),
            quantity: { gt: 0 },
          },
          select: { materialId: true, locationId: true, quantity: true },
        })
      : [];
    return {
      data: records.map((record) => ({
        ...this.toBalance(
          record,
          allocations.filter((item) => item.materialId === record.materialId),
        ),
        material: record.material,
      })),
      pagination: this.pagination(query, total),
    };
  }

  async ensureLocations(database: PrismaService | Prisma.TransactionClient) {
    await database.housekeepingInventoryLocation.createMany({
      data: (
        ['STOCKROOM', 'LAUNDRY', 'MAINTENANCE', 'GENERAL_USE'] as const
      ).map((type) => ({
        key: type,
        type,
        name: {
          STOCKROOM: 'Stockroom',
          LAUNDRY: 'Laundry',
          MAINTENANCE: 'Maintenance',
          GENERAL_USE: 'General use',
        }[type],
      })),
      skipDuplicates: true,
    });
    const rooms = await database.accommodationUnit.findMany({
      where: { inventoryLocation: null },
      select: { id: true, name: true },
    });
    if (rooms.length)
      await database.housekeepingInventoryLocation.createMany({
        data: rooms.map((room) => ({
          key: `ROOM:${room.id}`,
          type: 'ROOM',
          name: room.name,
          accommodationUnitId: room.id,
        })),
        skipDuplicates: true,
      });
  }

  async locationFor(
    database: PrismaService | Prisma.TransactionClient,
    type: MaterialLocation,
    accommodationUnitId?: string,
  ): Promise<LocationRecord> {
    const key = type === 'ROOM' ? `ROOM:${accommodationUnitId}` : type;
    const existing = await database.housekeepingInventoryLocation.findUnique({
      where: { key },
      select: inventoryLocationSelect,
    });
    if (existing)
      return {
        ...existing,
        name: existing.accommodationUnit?.name ?? existing.name,
      };
    if (type === 'ROOM') {
      if (!accommodationUnitId)
        throw new BadRequestException(
          'Room location requires an accommodation unit',
        );
      const room = await database.accommodationUnit.findUnique({
        where: { id: accommodationUnitId },
        select: { id: true, name: true },
      });
      if (!room) throw new NotFoundException('Accommodation unit not found');
      return database.housekeepingInventoryLocation.upsert({
        where: { key },
        create: { key, type, name: room.name, accommodationUnitId },
        update: { name: room.name },
        select: inventoryLocationSelect,
      });
    }
    return database.housekeepingInventoryLocation.upsert({
      where: { key },
      create: {
        key,
        type,
        name: {
          STOCKROOM: 'Stockroom',
          LAUNDRY: 'Laundry',
          MAINTENANCE: 'Maintenance',
          GENERAL_USE: 'General use',
        }[type],
      },
      update: {},
      select: inventoryLocationSelect,
    });
  }

  private pagination(query: { page: number; limit: number }, total: number) {
    return {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  async getMovement(
    id: string,
  ): Promise<HousekeepingMaterialMovementResponseDto> {
    const record = await this.prisma.housekeepingMaterialMovement.findUnique({
      where: { id },
      select: movementSelect,
    });
    if (!record)
      throw new NotFoundException('Housekeeping material movement not found');
    return this.toMovementResponse(record);
  }

  async createMovement(
    actor: AccessTokenPayload,
    dto: CreateHousekeepingMaterialMovementDto,
    context: SessionContext,
    database: PrismaService | Prisma.TransactionClient = this.prisma,
    options: MovementCreationOptions = {},
  ): Promise<HousekeepingMaterialMovementResponseDto> {
    const fingerprint = this.fingerprint(actor, dto);
    const operation = async (tx: Prisma.TransactionClient) => {
      // Room -> task -> sorted material locks match the housekeeping lifecycle.
      const stockroom = await this.locationFor(tx, 'STOCKROOM');
      const sourceId =
        dto.sourceLocationId ??
        (['ISSUE', 'ADJUSTMENT_OUT'].includes(dto.type)
          ? stockroom.id
          : undefined);
      const destinationId =
        dto.destinationLocationId ??
        (['STOCK_IN', 'ADJUSTMENT_IN', 'RETURN_TO_STOCK'].includes(dto.type)
          ? stockroom.id
          : undefined);
      const locations = await tx.housekeepingInventoryLocation.findMany({
        where: {
          id: {
            in: [sourceId, destinationId].filter((id): id is string =>
              Boolean(id),
            ),
          },
        },
        select: inventoryLocationSelect,
      });
      const source =
        locations.find((location) => location.id === sourceId) ?? null;
      const destination =
        locations.find((location) => location.id === destinationId) ?? null;
      if ((sourceId && !source) || (destinationId && !destination))
        throw new NotFoundException('Inventory location not found');
      await this.lockRooms(
        tx,
        locations.flatMap((location) =>
          location.accommodationUnitId ? [location.accommodationUnitId] : [],
        ),
      );
      if (dto.housekeepingTaskId)
        await this.lockTask(tx, dto.housekeepingTaskId);
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`housekeeping-material-movement:${dto.idempotencyKey}`}, 0))::text AS lock`,
      );
      const existing = await tx.housekeepingMaterialMovement.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
        select: { id: true, idempotencyFingerprint: true },
      });
      if (existing) {
        if (existing.idempotencyFingerprint !== fingerprint)
          throw new ConflictException(
            'Idempotency key was used with different material movement details',
          );
        return tx.housekeepingMaterialMovement.findUniqueOrThrow({
          where: { id: existing.id },
          select: movementSelect,
        });
      }
      if (source?.accommodationUnit)
        source.name = source.accommodationUnit.name;
      if (destination?.accommodationUnit)
        destination.name = destination.accommodationUnit.name;
      this.validateLocations(dto, source, destination);
      const task = dto.housekeepingTaskId
        ? await tx.housekeepingTask.findUnique({
            where: { id: dto.housekeepingTaskId },
            select: { id: true, status: true, accommodationUnitId: true },
          })
        : null;
      if (dto.housekeepingTaskId && !task)
        throw new NotFoundException('Housekeeping task not found');
      if (task && !['PENDING', 'IN_PROGRESS'].includes(task.status))
        throw new ConflictException(
          'Materials cannot be changed for a completed or cancelled task',
        );
      if (
        task &&
        locations.some(
          (location) =>
            location.type === 'ROOM' &&
            location.accommodationUnitId !== task.accommodationUnitId,
        )
      )
        throw new BadRequestException(
          'Housekeeping task does not match the selected room',
        );
      const ids = dto.lines.map((line) => line.materialId);
      if (!ids.length || new Set(ids).size !== ids.length)
        throw new BadRequestException(
          'Each material may appear only once per movement',
        );
      await this.lockMaterials(tx, ids);
      const materials = await tx.housekeepingMaterial.findMany({
        where: { id: { in: ids } },
        select: materialSelect,
      });
      if (materials.length !== ids.length)
        throw new NotFoundException('Housekeeping material not found');
      const changes = [];
      for (const line of dto.lines) {
        const material = materials.find(
          (material) => material.id === line.materialId,
        )!;
        if (material.status !== 'ACTIVE')
          throw new ConflictException(`Material ${material.sku} is inactive`);
        const quantity = new Prisma.Decimal(line.quantity);
        if (
          !quantity.isFinite() ||
          quantity.lte(0) ||
          quantity.decimalPlaces() > 3 ||
          quantity.gt('99999999999.999')
        )
          throw new BadRequestException(
            'Use a positive quantity with at most 3 decimals',
          );
        if (dto.type === 'CONSUME' && material.kind !== 'CONSUMABLE')
          throw new BadRequestException('Only consumables may be consumed');
        if (dto.type === 'TRANSFER' && material.kind !== 'REUSABLE')
          throw new BadRequestException(
            'Only reusable materials may be transferred',
          );
        if (
          material.kind === 'CONSUMABLE' &&
          destination &&
          ['LAUNDRY', 'MAINTENANCE'].includes(destination.type)
        )
          throw new BadRequestException(
            'Consumables cannot be placed in laundry or maintenance',
          );
        const totals = this.materialTotals(material);
        const sourceBalance = source
          ? material.balances.find(
              (balance) => balance.locationId === source.id,
            )
          : undefined;
        if (source) {
          const allocations =
            await tx.housekeepingTaskMaterialAllocation.findMany({
              where: {
                materialId: material.id,
                locationId: source.id,
                quantity: { gt: 0 },
              },
              select: { id: true, housekeepingTaskId: true, quantity: true },
            });
          const own = task
            ? allocations.find(
                (allocation) => allocation.housekeepingTaskId === task.id,
              )
            : undefined;
          if (
            options.sourceAllocationId &&
            own?.id !== options.sourceAllocationId
          )
            throw new ConflictException(
              'Allocation does not belong to this task and location',
            );
          const reserved = allocations
            .filter((allocation) => allocation.id !== own?.id)
            .reduce(
              (total, item) => total.add(item.quantity),
              new Prisma.Decimal(0),
            );
          const available = (
            sourceBalance?.quantity ?? new Prisma.Decimal(0)
          ).sub(reserved);
          if (
            available.lt(quantity) ||
            (options.sourceAllocationId && (!own || own.quantity.lt(quantity)))
          )
            throw new ConflictException({
              statusCode: 409,
              code: 'INVENTORY_QUANTITY_CONFLICT',
              message: `Insufficient available quantity for ${material.sku}. Refresh stock and review the quantity.`,
              materialId: material.id,
              locationId: source.id,
              availableQuantity: Prisma.Decimal.max(0, available).toString(),
            });
          if (own)
            await tx.housekeepingTaskMaterialAllocation.update({
              where: { id: own.id },
              data: {
                quantity: own.quantity.sub(
                  Prisma.Decimal.min(quantity, own.quantity),
                ),
              },
            });
          await tx.housekeepingMaterialBalance.update({
            where: {
              materialId_locationId: {
                materialId: material.id,
                locationId: source.id,
              },
            },
            data: { quantity: { decrement: quantity } },
          });
        }
        if (destination) {
          const current =
            material.balances.find(
              (balance) => balance.locationId === destination.id,
            )?.quantity ?? new Prisma.Decimal(0);
          if (current.add(quantity).gt('99999999999.999'))
            throw new ConflictException(
              'Material balance exceeds supported quantity',
            );
          await tx.housekeepingMaterialBalance.upsert({
            where: {
              materialId_locationId: {
                materialId: material.id,
                locationId: destination.id,
              },
            },
            create: {
              materialId: material.id,
              locationId: destination.id,
              quantity,
            },
            update: { quantity: { increment: quantity } },
          });
          if (
            task &&
            options.allocateToTask !== false &&
            ['ROOM', 'GENERAL_USE'].includes(destination.type)
          )
            await tx.housekeepingTaskMaterialAllocation.upsert({
              where: {
                housekeepingTaskId_materialId_locationId: {
                  housekeepingTaskId: task.id,
                  materialId: material.id,
                  locationId: destination.id,
                },
              },
              create: {
                housekeepingTaskId: task.id,
                materialId: material.id,
                locationId: destination.id,
                quantity,
              },
              update: { quantity: { increment: quantity } },
            });
        }
        const after = totals.onHand
          .add(destination?.type === 'STOCKROOM' ? quantity : 0)
          .sub(source?.type === 'STOCKROOM' ? quantity : 0);
        const afterInUse = totals.inUse
          .add(destination && destination.type !== 'STOCKROOM' ? quantity : 0)
          .sub(source && source.type !== 'STOCKROOM' ? quantity : 0);
        if (after.gt('99999999999.999') || afterInUse.gt('99999999999.999'))
          throw new ConflictException(
            'Material summary exceeds supported quantity',
          );
        changes.push({
          materialId: material.id,
          quantity,
          beforeQuantity: totals.onHand,
          afterQuantity: after,
          beforeInUseQuantity: totals.inUse,
          afterInUseQuantity: afterInUse,
        });
      }
      const header = await tx.housekeepingMaterialMovement.create({
        data: {
          type: dto.type,
          housekeepingTaskId: dto.housekeepingTaskId ?? null,
          reservationId: dto.reservationId ?? null,
          reference: dto.reference ?? null,
          reason: dto.reason ?? null,
          idempotencyKey: dto.idempotencyKey,
          idempotencyFingerprint: fingerprint,
          createdByUserId: actor.sub,
          lines: {
            create: changes.map((change) => ({
              ...change,
              sourceLocationId: source?.id,
              destinationLocationId: destination?.id,
              sourceLocationSnapshot: source ? { ...source } : Prisma.JsonNull,
              destinationLocationSnapshot: destination
                ? { ...destination }
                : Prisma.JsonNull,
            })),
          },
        },
        select: movementSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_MATERIAL_MOVEMENT_POSTED',
          targetType: 'HOUSEKEEPING_MATERIAL_MOVEMENT',
          targetId: header.id,
          details: {
            type: dto.type,
            housekeepingTaskId: dto.housekeepingTaskId ?? null,
            sourceLocationId: source?.id ?? null,
            destinationLocationId: destination?.id ?? null,
            lines: changes.map((change) => ({
              materialId: change.materialId,
              quantity: change.quantity.toString(),
            })),
          },
          context,
        },
        tx,
      );
      return header;
    };
    const record =
      database === this.prisma
        ? await this.prisma.$transaction(operation, { timeout: 20000 })
        : await operation(database);
    return this.toMovementResponse(record);
  }

  private validateLocations(
    dto: CreateHousekeepingMaterialMovementDto,
    source: LocationRecord | null,
    destination: LocationRecord | null,
  ) {
    if (source?.id === destination?.id && source)
      throw new BadRequestException('Source and destination must differ');
    const rules: Record<string, [boolean, boolean]> = {
      STOCK_IN: [false, true],
      ADJUSTMENT_IN: [false, true],
      ISSUE: [true, true],
      TRANSFER: [true, true],
      RETURN_TO_STOCK: [true, true],
      CONSUME: [true, false],
      DISPOSE: [true, false],
      ADJUSTMENT_OUT: [true, false],
    };
    const [needsSource, needsDestination] = rules[dto.type];
    if (
      needsSource !== Boolean(source) ||
      needsDestination !== Boolean(destination)
    )
      throw new BadRequestException(
        'Select the required source and destination locations for this action',
      );
    if (
      dto.type === 'ISSUE' &&
      (source?.type !== 'STOCKROOM' || destination?.type === 'STOCKROOM')
    )
      throw new BadRequestException(
        'Issue supplies from the stockroom to a use location',
      );
    if (
      dto.type === 'RETURN_TO_STOCK' &&
      (source?.type === 'STOCKROOM' || destination?.type !== 'STOCKROOM')
    )
      throw new BadRequestException(
        'Returns must move materials back to stockroom',
      );
    if (
      ['STOCK_IN', 'ADJUSTMENT_IN'].includes(dto.type) &&
      destination?.type !== 'STOCKROOM'
    )
      throw new BadRequestException('Incoming stock must go to stockroom');
    if (
      dto.type === 'TRANSFER' &&
      (source?.type === 'STOCKROOM' || destination?.type === 'STOCKROOM')
    )
      throw new BadRequestException(
        'Use issue or return for stockroom movements',
      );
    if (
      ['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'DISPOSE'].includes(dto.type) &&
      !dto.reason
    )
      throw new BadRequestException(
        'Adjustments and disposal require a reason',
      );
  }

  private async resolveMaterialUnit(
    tx: Prisma.TransactionClient,
    unitId: string,
  ): Promise<MaterialUnitRecord> {
    const delegate = (
      tx as unknown as {
        housekeepingMaterialUnit?: Prisma.TransactionClient['housekeepingMaterialUnit'];
      }
    ).housekeepingMaterialUnit;
    if (!delegate)
      throw new ConflictException('Material unit catalog is unavailable');
    const unit = await delegate.findUnique({
      where: { id: unitId },
      select: materialUnitSelect,
    });
    if (!unit) throw new NotFoundException('Material unit not found');
    if (!unit.isActive)
      throw new ConflictException('Material unit is inactive');
    return unit;
  }

  private toMaterialResponse(
    record: MaterialRecord,
  ): HousekeepingMaterialResponseDto {
    const { onHand, inUse } = this.materialTotals(record);
    const stockState = onHand.eq(0)
      ? 'OUT_OF_STOCK'
      : onHand.lte(record.lowStockThreshold)
        ? 'LOW_STOCK'
        : 'IN_STOCK';
    return {
      id: record.id,
      sku: record.sku,
      name: record.name,
      description: record.description,
      kind: record.kind,
      purpose: record.purpose,
      unit: {
        id: record.unit.id,
        code: record.unit.code,
        symbol: record.unit.symbol,
        isActive: record.unit.isActive,
      },
      lowStockThreshold: record.lowStockThreshold.toString(),
      onHandQuantity: onHand.toString(),
      inUseQuantity: inUse.toString(),
      balances: record.balances.map((balance) =>
        this.toBalance(balance, record.taskAllocations),
      ),
      stockState,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toMovementResponse(
    record: MovementRecord,
  ): HousekeepingMaterialMovementResponseDto {
    return {
      id: record.id,
      type: record.type,
      housekeepingTaskId: record.housekeepingTaskId,
      reservationId: record.reservationId,
      reference: record.reference,
      reason: record.reason,
      createdBy: {
        id: record.createdBy.id,
        firstName: record.createdBy.firstName,
        lastName: record.createdBy.lastName,
        role: record.createdBy.role.key,
      },
      lines: record.lines.map((line) => ({
        id: line.id,
        material: {
          id: line.material.id,
          sku: line.material.sku,
          name: line.material.name,
          kind: line.material.kind,
          purpose: line.material.purpose,
          unit: line.material.unit,
        },
        quantity: line.quantity.toString(),
        beforeQuantity: line.beforeQuantity.toString(),
        afterQuantity: line.afterQuantity.toString(),
        beforeInUseQuantity: line.beforeInUseQuantity.toString(),
        afterInUseQuantity: line.afterInUseQuantity.toString(),
        sourceLocation: line.sourceLocationSnapshot as LocationRecord | null,
        destinationLocation:
          line.destinationLocationSnapshot as LocationRecord | null,
      })),
      createdAt: record.createdAt.toISOString(),
    };
  }

  private toBalance(
    balance: BalanceRecord,
    allocations: Array<{ locationId: string; quantity: Prisma.Decimal }>,
  ) {
    const reserved = allocations
      .filter((item) => item.locationId === balance.locationId)
      .reduce((total, item) => total.add(item.quantity), new Prisma.Decimal(0));
    return {
      id: balance.id,
      quantity: balance.quantity.toString(),
      availableQuantity: Prisma.Decimal.max(
        0,
        balance.quantity.sub(reserved),
      ).toString(),
      location: {
        ...balance.location,
        name: balance.location.accommodationUnit?.name ?? balance.location.name,
      },
    };
  }

  private materialTotals(record: MaterialRecord) {
    return record.balances.reduce(
      (totals, balance) => {
        if (balance.location.type === 'STOCKROOM')
          totals.onHand = totals.onHand.add(balance.quantity);
        else totals.inUse = totals.inUse.add(balance.quantity);
        return totals;
      },
      { onHand: new Prisma.Decimal(0), inUse: new Prisma.Decimal(0) },
    );
  }

  private toMaterialUnitResponse(
    record: MaterialUnitRecord,
  ): HousekeepingMaterialUnitResponseDto {
    return {
      id: record.id,
      code: record.code,
      symbol: record.symbol,
      isActive: record.isActive,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private materialUnitSnapshot(
    record: MaterialUnitRecord,
  ): Prisma.InputJsonObject {
    return {
      id: record.id,
      code: record.code,
      symbol: record.symbol,
      isActive: record.isActive,
    };
  }

  private materialSnapshot(record: MaterialRecord): Prisma.InputJsonObject {
    return {
      id: record.id,
      sku: record.sku,
      name: record.name,
      kind: record.kind,
      purpose: record.purpose,
      unitId: record.unitId,
      lowStockThreshold: record.lowStockThreshold.toString(),
      onHandQuantity: this.materialTotals(record).onHand.toString(),
      inUseQuantity: this.materialTotals(record).inUse.toString(),
      status: record.status,
    };
  }

  private fingerprint(
    actor: AccessTokenPayload,
    dto: CreateHousekeepingMaterialMovementDto,
  ): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          actorUserId: actor.sub,
          type: dto.type,
          housekeepingTaskId: dto.housekeepingTaskId ?? null,
          reservationId: dto.reservationId ?? null,
          sourceLocationId: dto.sourceLocationId ?? null,
          destinationLocationId: dto.destinationLocationId ?? null,
          reference: dto.reference ?? null,
          reason: dto.reason ?? null,
          lines: [...dto.lines]
            .sort((a, b) => a.materialId.localeCompare(b.materialId))
            .map((line) => ({
              materialId: line.materialId,
              quantity: new Prisma.Decimal(line.quantity).toString(),
            })),
        }),
      )
      .digest('hex');
  }

  private async lockMaterials(tx: Prisma.TransactionClient, ids: string[]) {
    for (const id of [...new Set(ids)].sort()) {
      await this.lockMaterial(tx, id);
    }
  }

  private async lockRooms(tx: Prisma.TransactionClient, ids: string[]) {
    for (const id of [...new Set(ids)].sort()) {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${id}`}, 0))::text AS lock`,
      );
    }
  }

  private async lockTask(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`housekeeping-task:${id}`}, 0))::text AS lock`,
    );
  }

  private async lockMaterial(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM housekeeping_materials WHERE id = ${id}::uuid FOR UPDATE`,
    );
  }

  private isUniqueConflict(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }

  private throwIfUniqueConflict(error: unknown, message: string) {
    if (this.isUniqueConflict(error)) throw new ConflictException(message);
  }
}
