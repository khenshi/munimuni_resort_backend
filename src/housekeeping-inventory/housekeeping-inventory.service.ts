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
  MaterialMovementType,
  UpdateHousekeepingMaterialDto,
} from './dto/housekeeping-inventory.dto';

const materialSelect = {
  id: true,
  sku: true,
  name: true,
  description: true,
  kind: true,
  unitOfMeasure: true,
  lowStockThreshold: true,
  onHandQuantity: true,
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
        if (dto.status === 'INACTIVE' && before.onHandQuantity.gt(0)) {
          throw new ConflictException(
            'Material must have zero stock before it can be deactivated',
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
      lines: query.materialId
        ? { some: { materialId: query.materialId } }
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
          await this.validateMovementContext(tx, dto);
          const materialIds = dto.lines.map((line) => line.materialId);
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
          const changes = dto.lines.map((line) => {
            const material = byId.get(line.materialId);
            if (!material)
              throw new NotFoundException('Housekeeping material not found');
            if (material.status !== 'ACTIVE') {
              throw new ConflictException(
                `Material ${material.sku} is inactive`,
              );
            }
            const before = material.onHandQuantity;
            const quantity = new Prisma.Decimal(line.quantity);
            const after = this.nextQuantity(dto.type, before, quantity);
            if (after.lt(0)) {
              throw new ConflictException(
                `Insufficient stock for material ${material.sku}`,
              );
            }
            return { material, quantity, before, after };
          });
          if (dto.type === 'RETURN_TO_STOCK') {
            await this.validateReturnQuantities(
              tx,
              dto.sourceMovementId!,
              changes,
            );
          }
          const created = await tx.housekeepingMaterialMovement.create({
            data: {
              type: dto.type,
              housekeepingTaskId: dto.housekeepingTaskId ?? null,
              sourceMovementId: dto.sourceMovementId ?? null,
              reference: dto.reference ?? null,
              reason: dto.reason ?? null,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: fingerprint,
              createdByUserId: actor.sub,
              lines: {
                create: changes.map((change) => ({
                  materialId: change.material.id,
                  quantity: change.quantity,
                  beforeQuantity: change.before,
                  afterQuantity: change.after,
                })),
              },
            },
            select: movementSelect,
          });
          for (const change of changes) {
            await tx.housekeepingMaterial.update({
              where: { id: change.material.id },
              data: { onHandQuantity: change.after },
            });
          }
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

  private async validateMovementContext(
    tx: Prisma.TransactionClient,
    dto: CreateHousekeepingMaterialMovementDto,
  ) {
    if (dto.housekeepingTaskId) {
      const task = await tx.housekeepingTask.findUnique({
        where: { id: dto.housekeepingTaskId },
        select: { id: true },
      });
      if (!task) throw new NotFoundException('Housekeeping task not found');
    }
    if (dto.type === 'RETURN_TO_STOCK') {
      if (!dto.sourceMovementId) {
        throw new BadRequestException(
          'Return-to-stock movements require the original issue movement',
        );
      }
      const source = await tx.housekeepingMaterialMovement.findUnique({
        where: { id: dto.sourceMovementId },
        select: { id: true, type: true },
      });
      if (!source || source.type !== 'ISSUE') {
        throw new BadRequestException(
          'Return-to-stock movements must reference an issue movement',
        );
      }
    } else if (dto.sourceMovementId) {
      throw new BadRequestException(
        'Only return-to-stock movements may reference an issue movement',
      );
    }
  }

  private async validateReturnQuantities(
    tx: Prisma.TransactionClient,
    sourceMovementId: string,
    changes: Array<{
      material: MaterialRecord;
      quantity: Prisma.Decimal;
    }>,
  ) {
    const sourceLines = await tx.housekeepingMaterialMovementLine.findMany({
      where: { movementId: sourceMovementId },
      select: { materialId: true, quantity: true },
    });
    const sourceByMaterial = new Map(
      sourceLines.map((line) => [line.materialId, line.quantity]),
    );
    const returnedLines = await tx.housekeepingMaterialMovementLine.findMany({
      where: {
        movement: { sourceMovementId },
      },
      select: { materialId: true, quantity: true },
    });
    for (const change of changes) {
      const issued = sourceByMaterial.get(change.material.id);
      if (!issued) {
        throw new BadRequestException(
          `Material ${change.material.sku} was not part of the original issue`,
        );
      }
      const alreadyReturned = returnedLines
        .filter((line) => line.materialId === change.material.id)
        .reduce((sum, line) => sum.add(line.quantity), new Prisma.Decimal(0));
      if (alreadyReturned.add(change.quantity).gt(issued)) {
        throw new ConflictException(
          `Return exceeds the unreturned quantity for material ${change.material.sku}`,
        );
      }
    }
  }

  private nextQuantity(
    type: MaterialMovementType,
    before: Prisma.Decimal,
    quantity: Prisma.Decimal,
  ): Prisma.Decimal {
    return type === 'ISSUE' || type === 'ADJUSTMENT_OUT'
      ? before.sub(quantity)
      : before.add(quantity);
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
      })),
      createdAt: record.createdAt.toISOString(),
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
          lines: dto.lines,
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
