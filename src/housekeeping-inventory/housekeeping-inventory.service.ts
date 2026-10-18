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
  CreateHousekeepingMaterialMovementDto,
  HousekeepingMaterialListResponseDto,
  HousekeepingMaterialMovementListResponseDto,
  HousekeepingMaterialMovementResponseDto,
  HousekeepingMaterialResponseDto,
  ListHousekeepingMaterialMovementsQueryDto,
  ListHousekeepingMaterialsQueryDto,
  MaterialLocation,
  UpdateHousekeepingMaterialDto,
} from './dto/housekeeping-inventory.dto';

const holdingReferenceSelect = {
  id: true,
  originMovementId: true,
  location: true,
  accommodationUnitId: true,
  accommodationUnit: { select: { id: true, code: true, name: true } },
  housekeepingTaskId: true,
} satisfies Prisma.HousekeepingMaterialHoldingSelect;
const holdingSelect = {
  ...holdingReferenceSelect,
  materialId: true,
  quantity: true,
} satisfies Prisma.HousekeepingMaterialHoldingSelect;
type HoldingRecord = Prisma.HousekeepingMaterialHoldingGetPayload<{
  select: typeof holdingSelect;
}>;

const materialSelect = {
  id: true,
  sku: true,
  name: true,
  description: true,
  kind: true,
  unitOfMeasure: true,
  lowStockThreshold: true,
  onHandQuantity: true,
  inUseQuantity: true,
  holdings: {
    where: { quantity: { gt: 0 } },
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    select: holdingSelect,
  },
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.HousekeepingMaterialSelect;
type MaterialRecord = Prisma.HousekeepingMaterialGetPayload<{
  select: typeof materialSelect;
}>;

const movementSelect = {
  id: true,
  type: true,
  housekeepingTaskId: true,
  sourceMovementId: true,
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
      sourceHolding: { select: holdingReferenceSelect },
      destinationHolding: { select: holdingReferenceSelect },
      material: {
        select: {
          id: true,
          sku: true,
          name: true,
          kind: true,
          unitOfMeasure: true,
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

  async createMaterial(
    actor: AccessTokenPayload,
    dto: CreateHousekeepingMaterialDto,
    context: SessionContext,
  ): Promise<HousekeepingMaterialResponseDto> {
    try {
      const material = await this.prisma.$transaction(async (tx) => {
        const record = await tx.housekeepingMaterial.create({
          data: {
            sku: dto.sku,
            name: dto.name,
            description: dto.description ?? null,
            kind: dto.kind,
            unitOfMeasure: dto.unitOfMeasure,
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
        if (
          dto.status === 'INACTIVE' &&
          (before.onHandQuantity.gt(0) || before.inUseQuantity.gt(0))
        ) {
          throw new ConflictException(
            'Material must have zero available and in-use stock before it can be deactivated',
          );
        }
        const after = await tx.housekeepingMaterial.update({
          where: { id },
          data: {
            name: dto.name,
            description: dto.description,
            unitOfMeasure: dto.unitOfMeasure,
            lowStockThreshold: dto.lowStockThreshold,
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
    const where: Prisma.HousekeepingMaterialMovementWhereInput = {
      type: query.type,
      housekeepingTaskId: query.housekeepingTaskId,
      createdByUserId: query.createdByUserId,
      createdAt:
        query.from || query.to
          ? {
              gte: query.from ? new Date(query.from) : undefined,
              lte: query.to ? new Date(query.to) : undefined,
            }
          : undefined,
      lines:
        query.materialId ||
        query.sourceHoldingId ||
        query.location ||
        query.accommodationUnitId
          ? {
              some: {
                materialId: query.materialId,
                sourceHoldingId: query.sourceHoldingId,
                ...(query.location || query.accommodationUnitId
                  ? {
                      OR: [
                        {
                          sourceHolding: {
                            location: query.location,
                            accommodationUnitId: query.accommodationUnitId,
                          },
                        },
                        {
                          destinationHolding: {
                            location: query.location,
                            accommodationUnitId: query.accommodationUnitId,
                          },
                        },
                      ],
                    }
                  : {}),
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
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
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
  ): Promise<HousekeepingMaterialMovementResponseDto> {
    const fingerprint = this.fingerprint(actor, dto);
    try {
      const movement = await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`housekeeping-material-movement:${dto.idempotencyKey}`}, 0))::text AS lock`,
          );
          const existing = await tx.housekeepingMaterialMovement.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            select: { id: true, idempotencyFingerprint: true },
          });
          if (existing) {
            if (existing.idempotencyFingerprint !== fingerprint) {
              throw new ConflictException(
                'Idempotency key was used with different material movement details',
              );
            }
            return tx.housekeepingMaterialMovement.findUniqueOrThrow({
              where: { id: existing.id },
              select: movementSelect,
            });
          }
          const destination = await this.resolveDestination(tx, dto);
          const materialIds = dto.lines.map((line) => line.materialId);
          if (new Set(materialIds).size !== materialIds.length) {
            throw new BadRequestException(
              'Each material may appear only once per movement',
            );
          }
          await this.lockMaterials(tx, materialIds);
          const materials = await tx.housekeepingMaterial.findMany({
            where: { id: { in: materialIds } },
            select: materialSelect,
          });
          if (materials.length !== materialIds.length) {
            throw new NotFoundException(
              'One or more housekeeping materials not found',
            );
          }
          const byId = new Map(
            materials.map((material) => [material.id, material]),
          );
          const sourceIds = dto.lines.flatMap((line) =>
            line.sourceHoldingId ? [line.sourceHoldingId] : [],
          );
          for (const id of [...new Set(sourceIds)].sort()) {
            await tx.$queryRaw(
              Prisma.sql`SELECT id FROM housekeeping_material_holdings WHERE id = ${id}::uuid FOR UPDATE`,
            );
          }
          const sources = sourceIds.length
            ? await tx.housekeepingMaterialHolding.findMany({
                where: { id: { in: sourceIds } },
                select: holdingSelect,
              })
            : [];
          const sourceById = new Map(
            sources.map((holding) => [holding.id, holding]),
          );
          const changes = dto.lines.map((line) => {
            const material = byId.get(line.materialId)!;
            if (material.status !== 'ACTIVE')
              throw new ConflictException(
                `Material ${material.sku} is inactive`,
              );
            const quantity = new Prisma.Decimal(line.quantity);
            const source = line.sourceHoldingId
              ? sourceById.get(line.sourceHoldingId)
              : undefined;
            const needsSource = [
              'TRANSFER',
              'RETURN_TO_STOCK',
              'CONSUME',
              'DISPOSE',
            ].includes(dto.type);
            if (needsSource && !source)
              throw new NotFoundException('Source material holding not found');
            if (!needsSource && line.sourceHoldingId)
              throw new BadRequestException(
                'This movement cannot have a source holding',
              );
            if (source) {
              if (source.materialId !== material.id)
                throw new BadRequestException(
                  'Source holding belongs to a different material',
                );
              if (source.quantity.lt(quantity))
                throw new ConflictException(
                  `Insufficient holding quantity for material ${material.sku}`,
                );
              if (
                dto.sourceMovementId &&
                dto.sourceMovementId !== source.originMovementId
              )
                throw new BadRequestException(
                  'Source holding does not belong to the specified original issue',
                );
              if (
                destination.taskUnitId &&
                source.location === 'ROOM' &&
                destination.location !== 'ROOM' &&
                destination.taskUnitId !== source.accommodationUnitId
              )
                throw new BadRequestException(
                  'Housekeeping task does not match the source room',
                );
            }
            if (dto.type === 'CONSUME' && material.kind !== 'CONSUMABLE')
              throw new BadRequestException(
                'Only consumable materials may be consumed',
              );
            if (dto.type === 'TRANSFER' && material.kind !== 'REUSABLE')
              throw new BadRequestException(
                'Only reusable materials may be transferred',
              );
            if (
              material.kind === 'CONSUMABLE' &&
              (destination.location === 'LAUNDRY' ||
                destination.location === 'MAINTENANCE')
            )
              throw new BadRequestException(
                'Consumables cannot be placed in laundry or maintenance',
              );
            if (
              source &&
              dto.type === 'TRANSFER' &&
              source.location === destination.location &&
              source.accommodationUnitId === destination.accommodationUnitId &&
              source.housekeepingTaskId === (dto.housekeepingTaskId ?? null)
            )
              throw new BadRequestException(
                'Transfer destination must differ from the source holding',
              );
            const before = material.onHandQuantity;
            const beforeInUse = material.inUseQuantity;
            const after = ['ISSUE', 'ADJUSTMENT_OUT'].includes(dto.type)
              ? before.sub(quantity)
              : ['STOCK_IN', 'RETURN_TO_STOCK', 'ADJUSTMENT_IN'].includes(
                    dto.type,
                  )
                ? before.add(quantity)
                : before;
            const afterInUse =
              dto.type === 'ISSUE'
                ? beforeInUse.add(quantity)
                : ['RETURN_TO_STOCK', 'CONSUME', 'DISPOSE'].includes(dto.type)
                  ? beforeInUse.sub(quantity)
                  : beforeInUse;
            if (after.lt(0))
              throw new ConflictException(
                `Insufficient stock for material ${material.sku}`,
              );
            if (afterInUse.lt(0))
              throw new ConflictException(
                `In-use balance is inconsistent for material ${material.sku}`,
              );
            if (after.gt('99999999999.999') || afterInUse.gt('99999999999.999'))
              throw new ConflictException(
                'Material balance exceeds supported quantity',
              );
            return {
              material,
              quantity,
              before,
              after,
              beforeInUse,
              afterInUse,
              source,
            };
          });
          const origins = new Set(
            changes.flatMap((change) =>
              change.source ? [change.source.originMovementId] : [],
            ),
          );
          const header = await tx.housekeepingMaterialMovement.create({
            data: {
              type: dto.type,
              housekeepingTaskId: dto.housekeepingTaskId ?? null,
              sourceMovementId: origins.size === 1 ? [...origins][0] : null,
              reference: dto.reference ?? null,
              reason: dto.reason ?? null,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: fingerprint,
              createdByUserId: actor.sub,
            },
            select: { id: true },
          });
          for (const change of changes) {
            let destinationHoldingId: string | null = null;
            if (dto.type === 'ISSUE' || dto.type === 'TRANSFER') {
              const holding = await tx.housekeepingMaterialHolding.create({
                data: {
                  materialId: change.material.id,
                  originMovementId:
                    change.source?.originMovementId ?? header.id,
                  quantity: change.quantity,
                  location: destination.location!,
                  accommodationUnitId: destination.accommodationUnitId,
                  housekeepingTaskId: dto.housekeepingTaskId ?? null,
                },
                select: { id: true },
              });
              destinationHoldingId = holding.id;
            }
            if (change.source) {
              await tx.housekeepingMaterialHolding.update({
                where: { id: change.source.id },
                data: { quantity: change.source.quantity.sub(change.quantity) },
              });
            }
            await tx.housekeepingMaterialMovementLine.create({
              data: {
                movementId: header.id,
                materialId: change.material.id,
                quantity: change.quantity,
                beforeQuantity: change.before,
                afterQuantity: change.after,
                beforeInUseQuantity: change.beforeInUse,
                afterInUseQuantity: change.afterInUse,
                sourceHoldingId: change.source?.id ?? null,
                destinationHoldingId,
              },
            });
            await tx.housekeepingMaterial.update({
              where: { id: change.material.id },
              data: {
                onHandQuantity: change.after,
                inUseQuantity: change.afterInUse,
              },
            });
          }
          const created =
            await tx.housekeepingMaterialMovement.findUniqueOrThrow({
              where: { id: header.id },
              select: movementSelect,
            });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'HOUSEKEEPING_MATERIAL_MOVEMENT_POSTED',
              targetType: 'HOUSEKEEPING_MATERIAL_MOVEMENT',
              targetId: created.id,
              details: {
                type: created.type,
                housekeepingTaskId: created.housekeepingTaskId,
                sourceMovementId: created.sourceMovementId,
                lines: changes.map((change) => ({
                  materialId: change.material.id,
                  sku: change.material.sku,
                  quantity: change.quantity.toString(),
                  beforeQuantity: change.before.toString(),
                  afterQuantity: change.after.toString(),
                  beforeInUseQuantity: change.beforeInUse.toString(),
                  afterInUseQuantity: change.afterInUse.toString(),
                  sourceHoldingId: change.source?.id ?? null,
                  destination: dto.destination
                    ? {
                        location: destination.location,
                        accommodationUnitId: destination.accommodationUnitId,
                      }
                    : null,
                })),
              },
              context,
            },
            tx,
          );
          return created;
        },
        { timeout: 10000 },
      );
      return this.toMovementResponse(movement);
    } catch (error: unknown) {
      if (this.isUniqueConflict(error)) {
        const existing =
          await this.prisma.housekeepingMaterialMovement.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            select: { id: true, idempotencyFingerprint: true },
          });
        if (existing) {
          if (existing.idempotencyFingerprint !== fingerprint) {
            throw new ConflictException(
              'Idempotency key was used with different material movement details',
            );
          }
          return this.getMovement(existing.id);
        }
      }
      throw error;
    }
  }

  private async resolveDestination(
    tx: Prisma.TransactionClient,
    dto: CreateHousekeepingMaterialMovementDto,
  ): Promise<{
    location?: MaterialLocation;
    accommodationUnitId: string | null;
    taskUnitId: string | null;
  }> {
    const task = dto.housekeepingTaskId
      ? await tx.housekeepingTask.findUnique({
          where: { id: dto.housekeepingTaskId },
          select: { accommodationUnitId: true },
        })
      : null;
    if (dto.housekeepingTaskId && !task)
      throw new NotFoundException('Housekeeping task not found');
    const needsDestination = dto.type === 'ISSUE' || dto.type === 'TRANSFER';
    if (needsDestination !== Boolean(dto.destination))
      throw new BadRequestException(
        needsDestination
          ? 'Issue and transfer require a destination'
          : 'This movement cannot have a destination',
      );
    if (
      ['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'DISPOSE'].includes(dto.type) &&
      !dto.reason
    )
      throw new BadRequestException(
        'Adjustments and disposal require a reason',
      );
    if (
      !['TRANSFER', 'RETURN_TO_STOCK', 'CONSUME', 'DISPOSE'].includes(
        dto.type,
      ) &&
      dto.sourceMovementId
    )
      throw new BadRequestException(
        'Only holding movements may reference an original issue',
      );
    let accommodationUnitId: string | null = null;
    if (dto.destination?.location === 'ROOM') {
      accommodationUnitId =
        dto.destination.accommodationUnitId ??
        task?.accommodationUnitId ??
        null;
      if (!accommodationUnitId)
        throw new BadRequestException(
          'Room destinations require a unit or housekeeping task',
        );
      if (task && task.accommodationUnitId !== accommodationUnitId)
        throw new BadRequestException(
          'Housekeeping task does not match the destination room',
        );
      const unit = await tx.accommodationUnit.findUnique({
        where: { id: accommodationUnitId },
        select: { id: true },
      });
      if (!unit) throw new NotFoundException('Accommodation unit not found');
    } else if (dto.destination?.accommodationUnitId) {
      throw new BadRequestException(
        'Only room destinations may specify an accommodation unit',
      );
    }
    return {
      location: dto.destination?.location,
      accommodationUnitId,
      taskUnitId: task?.accommodationUnitId ?? null,
    };
  }

  private toMaterialResponse(
    record: MaterialRecord,
  ): HousekeepingMaterialResponseDto {
    const stockState = record.onHandQuantity.eq(0)
      ? 'OUT_OF_STOCK'
      : record.onHandQuantity.lte(record.lowStockThreshold)
        ? 'LOW_STOCK'
        : 'IN_STOCK';
    return {
      id: record.id,
      sku: record.sku,
      name: record.name,
      description: record.description,
      kind: record.kind,
      unitOfMeasure: record.unitOfMeasure,
      lowStockThreshold: record.lowStockThreshold.toString(),
      onHandQuantity: record.onHandQuantity.toString(),
      inUseQuantity: record.inUseQuantity.toString(),
      holdings: record.holdings.map((holding) => ({
        ...this.toHoldingReference(holding),
        quantity: holding.quantity.toString(),
      })),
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
      sourceMovementId: record.sourceMovementId,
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
          unitOfMeasure: line.material.unitOfMeasure,
        },
        quantity: line.quantity.toString(),
        beforeQuantity: line.beforeQuantity.toString(),
        afterQuantity: line.afterQuantity.toString(),
        beforeInUseQuantity: line.beforeInUseQuantity.toString(),
        afterInUseQuantity: line.afterInUseQuantity.toString(),
        sourceHolding: line.sourceHolding,
        destinationHolding: line.destinationHolding,
      })),
      createdAt: record.createdAt.toISOString(),
    };
  }

  private toHoldingReference(holding: HoldingRecord) {
    return {
      id: holding.id,
      originMovementId: holding.originMovementId,
      location: holding.location,
      accommodationUnitId: holding.accommodationUnitId,
      accommodationUnit: holding.accommodationUnit,
      housekeepingTaskId: holding.housekeepingTaskId,
    };
  }

  private materialSnapshot(record: MaterialRecord): Prisma.InputJsonObject {
    return {
      id: record.id,
      sku: record.sku,
      name: record.name,
      kind: record.kind,
      unitOfMeasure: record.unitOfMeasure,
      lowStockThreshold: record.lowStockThreshold.toString(),
      onHandQuantity: record.onHandQuantity.toString(),
      inUseQuantity: record.inUseQuantity.toString(),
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
          sourceMovementId: dto.sourceMovementId ?? null,
          reference: dto.reference ?? null,
          reason: dto.reason ?? null,
          destination: dto.destination
            ? {
                location: dto.destination.location,
                accommodationUnitId:
                  dto.destination.accommodationUnitId ?? null,
              }
            : null,
          lines: [...dto.lines]
            .sort((a, b) => a.materialId.localeCompare(b.materialId))
            .map((line) => ({
              materialId: line.materialId,
              quantity: new Prisma.Decimal(line.quantity).toString(),
              sourceHoldingId: line.sourceHoldingId ?? null,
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
