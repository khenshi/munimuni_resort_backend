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
import {
  AccommodationTypeMaterialStandardsResponseDto,
  AccommodationUnitMaterialAdditionsResponseDto,
  CreateHousekeepingTaskTypeDto,
  HousekeepingTaskTypeListResponseDto,
  HousekeepingTaskTypeResponseDto,
  ListHousekeepingTaskTypesQueryDto,
  ReplaceAccommodationTypeMaterialStandardsDto,
  ReplaceAccommodationUnitMaterialAdditionsDto,
  ReplaceHousekeepingTaskTypeMaterialsDto,
  UpdateHousekeepingTaskTypeDto,
} from './dto/housekeeping-catalog.dto';

const materialSummarySelect = {
  id: true,
  sku: true,
  name: true,
  kind: true,
  unit: {
    select: {
      id: true,
      code: true,
      symbol: true,
    },
  },
} satisfies Prisma.HousekeepingMaterialSelect;

const taskTypeSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  defaultPriority: true,
  includeRoomMaterials: true,
  isActive: true,
  isSystem: true,
  materials: {
    orderBy: [
      { material: { name: 'asc' as const } },
      { materialId: 'asc' as const },
    ],
    select: {
      quantity: true,
      material: { select: materialSummarySelect },
    },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.HousekeepingTaskTypeSelect;

type TaskTypeRecord = Prisma.HousekeepingTaskTypeGetPayload<{
  select: typeof taskTypeSelect;
}>;

const standardSelect = {
  accommodationTypeId: true,
  quantity: true,
  unit: { select: { id: true, code: true, symbol: true } },
  material: { select: materialSummarySelect },
} satisfies Prisma.AccommodationTypeMaterialStandardSelect;

type StandardRecord = Prisma.AccommodationTypeMaterialStandardGetPayload<{
  select: typeof standardSelect;
}>;

const additionSelect = {
  accommodationUnitId: true,
  quantity: true,
  material: { select: materialSummarySelect },
} satisfies Prisma.AccommodationUnitMaterialAdditionSelect;

type AdditionRecord = Prisma.AccommodationUnitMaterialAdditionGetPayload<{
  select: typeof additionSelect;
}>;

@Injectable()
export class HousekeepingCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listTaskTypes(
    query: ListHousekeepingTaskTypesQueryDto,
  ): Promise<HousekeepingTaskTypeListResponseDto> {
    const where: Prisma.HousekeepingTaskTypeWhereInput = {
      isActive: query.isActive,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.housekeepingTaskType.findMany({
        where,
        select: taskTypeSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.housekeepingTaskType.count({ where }),
    ]);
    return {
      data: records.map((record) => this.toTaskTypeResponse(record)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getTaskType(id: string): Promise<HousekeepingTaskTypeResponseDto> {
    const record = await this.prisma.housekeepingTaskType.findUnique({
      where: { id },
      select: taskTypeSelect,
    });
    if (!record)
      throw new NotFoundException('Housekeeping task type not found');
    return this.toTaskTypeResponse(record);
  }

  async createTaskType(
    actor: AccessTokenPayload,
    dto: CreateHousekeepingTaskTypeDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskTypeResponseDto> {
    try {
      const record = await this.prisma.$transaction(async (tx) => {
        const created = await tx.housekeepingTaskType.create({
          data: {
            code: dto.code,
            name: dto.name,
            description: dto.description ?? null,
            defaultPriority: dto.defaultPriority,
            includeRoomMaterials: dto.includeRoomMaterials,
          },
          select: taskTypeSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'HOUSEKEEPING_TASK_TYPE_CREATED',
            targetType: 'HOUSEKEEPING_TASK_TYPE',
            targetId: created.id,
            details: { after: this.taskTypeSnapshot(created) },
            context,
          },
          tx,
        );
        return created;
      });
      return this.toTaskTypeResponse(record);
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error, 'Task type code is already in use');
      throw error;
    }
  }

  async updateTaskType(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateHousekeepingTaskTypeDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskTypeResponseDto> {
    const record = await this.prisma.$transaction(async (tx) => {
      const before = await tx.housekeepingTaskType.findUnique({
        where: { id },
        select: taskTypeSelect,
      });
      if (!before)
        throw new NotFoundException('Housekeeping task type not found');
      if (before.code === 'POST_CHECKOUT' && dto.isActive === false) {
        throw new ConflictException(
          'Post-checkout cleaning cannot be deactivated',
        );
      }
      const after = await tx.housekeepingTaskType.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          defaultPriority: dto.defaultPriority,
          includeRoomMaterials: dto.includeRoomMaterials,
          isActive: dto.isActive,
        },
        select: taskTypeSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_TYPE_UPDATED',
          targetType: 'HOUSEKEEPING_TASK_TYPE',
          targetId: id,
          details: {
            before: this.taskTypeSnapshot(before),
            after: this.taskTypeSnapshot(after),
          },
          context,
        },
        tx,
      );
      return after;
    });
    return this.toTaskTypeResponse(record);
  }

  async replaceTaskTypeMaterials(
    actor: AccessTokenPayload,
    taskTypeId: string,
    dto: ReplaceHousekeepingTaskTypeMaterialsDto,
    context: SessionContext,
  ): Promise<HousekeepingTaskTypeResponseDto> {
    this.assertUniqueMaterials(dto.materials);
    const record = await this.prisma.$transaction(async (tx) => {
      const taskType = await tx.housekeepingTaskType.findUnique({
        where: { id: taskTypeId },
        select: { id: true },
      });
      if (!taskType)
        throw new NotFoundException('Housekeeping task type not found');
      const materialIds = dto.materials.map((item) => item.materialId);
      const materials = await tx.housekeepingMaterial.findMany({
        where: { id: { in: materialIds }, status: 'ACTIVE' },
        select: { id: true },
      });
      if (materials.length !== materialIds.length) {
        throw new NotFoundException(
          'One or more active housekeeping materials not found',
        );
      }
      await tx.housekeepingTaskTypeMaterial.deleteMany({
        where: { taskTypeId },
      });
      if (dto.materials.length) {
        await tx.housekeepingTaskTypeMaterial.createMany({
          data: dto.materials.map((item) => ({
            taskTypeId,
            materialId: item.materialId,
            quantity: item.quantity,
          })),
        });
      }
      const after = await tx.housekeepingTaskType.findUniqueOrThrow({
        where: { id: taskTypeId },
        select: taskTypeSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'HOUSEKEEPING_TASK_TYPE_MATERIALS_UPDATED',
          targetType: 'HOUSEKEEPING_TASK_TYPE',
          targetId: taskTypeId,
          details: {
            materials: dto.materials.map((item) => ({
              materialId: item.materialId,
              quantity: item.quantity,
            })),
          },
          context,
        },
        tx,
      );
      return after;
    });
    return this.toTaskTypeResponse(record);
  }

  async listRoomStandards(
    accommodationTypeId: string,
  ): Promise<AccommodationTypeMaterialStandardsResponseDto> {
    const type = await this.prisma.accommodationType.findUnique({
      where: { id: accommodationTypeId },
      select: { id: true },
    });
    if (!type) throw new NotFoundException('Accommodation type not found');
    const records =
      await this.prisma.accommodationTypeMaterialStandard.findMany({
        where: { accommodationTypeId },
        select: standardSelect,
        orderBy: [{ material: { name: 'asc' } }, { materialId: 'asc' }],
      });
    return {
      accommodationTypeId,
      materials: records.map((record) => this.toStandardResponse(record)),
    };
  }

  async replaceRoomStandards(
    actor: AccessTokenPayload,
    accommodationTypeId: string,
    dto: ReplaceAccommodationTypeMaterialStandardsDto,
    context: SessionContext,
  ): Promise<AccommodationTypeMaterialStandardsResponseDto> {
    this.assertUniqueMaterials(dto.materials);
    const result = await this.prisma.$transaction(async (tx) => {
      const type = await tx.accommodationType.findUnique({
        where: { id: accommodationTypeId },
        select: { id: true },
      });
      if (!type) throw new NotFoundException('Accommodation type not found');
      const materialIds = dto.materials.map((item) => item.materialId);
      const materials = await tx.housekeepingMaterial.findMany({
        where: { id: { in: materialIds }, status: 'ACTIVE' },
        select: { id: true, unitId: true },
      });
      if (materials.length !== materialIds.length) {
        throw new NotFoundException(
          'One or more active housekeeping materials not found',
        );
      }
      const materialById = new Map(
        materials.map((material) => [material.id, material]),
      );
      await tx.accommodationTypeMaterialStandard.deleteMany({
        where: { accommodationTypeId },
      });
      if (dto.materials.length) {
        await tx.accommodationTypeMaterialStandard.createMany({
          data: dto.materials.map((item) => ({
            accommodationTypeId,
            materialId: item.materialId,
            unitId: materialById.get(item.materialId)?.unitId ?? null,
            quantity: item.quantity,
          })),
        });
      }
      const records = await tx.accommodationTypeMaterialStandard.findMany({
        where: { accommodationTypeId },
        select: standardSelect,
        orderBy: [{ material: { name: 'asc' } }, { materialId: 'asc' }],
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'ACCOMMODATION_TYPE_MATERIAL_STANDARDS_UPDATED',
          targetType: 'ACCOMMODATION_TYPE_MATERIAL_STANDARD',
          targetId: accommodationTypeId,
          details: {
            materials: dto.materials.map((item) => ({
              materialId: item.materialId,
              quantity: item.quantity,
            })),
          },
          context,
        },
        tx,
      );
      return records;
    });
    return {
      accommodationTypeId,
      materials: result.map((record) => this.toStandardResponse(record)),
    };
  }

  async listRoomAdditions(
    accommodationUnitId: string,
  ): Promise<AccommodationUnitMaterialAdditionsResponseDto> {
    const unit = await this.prisma.accommodationUnit.findUnique({
      where: { id: accommodationUnitId },
      select: { id: true },
    });
    if (!unit) throw new NotFoundException('Accommodation unit not found');
    const records =
      await this.prisma.accommodationUnitMaterialAddition.findMany({
        where: { accommodationUnitId },
        select: additionSelect,
        orderBy: [{ material: { name: 'asc' } }, { materialId: 'asc' }],
      });
    return {
      accommodationUnitId,
      materials: records.map((record) => this.toAdditionResponse(record)),
    };
  }

  async replaceRoomAdditions(
    actor: AccessTokenPayload,
    accommodationUnitId: string,
    dto: ReplaceAccommodationUnitMaterialAdditionsDto,
    context: SessionContext,
  ): Promise<AccommodationUnitMaterialAdditionsResponseDto> {
    this.assertUniqueMaterials(dto.materials);
    const records = await this.prisma.$transaction(async (tx) => {
      const unit = await tx.accommodationUnit.findUnique({
        where: { id: accommodationUnitId },
        select: { id: true },
      });
      if (!unit) throw new NotFoundException('Accommodation unit not found');
      const materialIds = dto.materials.map((item) => item.materialId);
      const materials = await tx.housekeepingMaterial.findMany({
        where: { id: { in: materialIds }, status: 'ACTIVE' },
        select: { id: true },
      });
      if (materials.length !== materialIds.length) {
        throw new NotFoundException(
          'One or more active housekeeping materials not found',
        );
      }
      await tx.accommodationUnitMaterialAddition.deleteMany({
        where: { accommodationUnitId },
      });
      if (dto.materials.length) {
        await tx.accommodationUnitMaterialAddition.createMany({
          data: dto.materials.map((item) => ({
            accommodationUnitId,
            materialId: item.materialId,
            quantity: item.quantity,
          })),
        });
      }
      const after = await tx.accommodationUnitMaterialAddition.findMany({
        where: { accommodationUnitId },
        select: additionSelect,
        orderBy: [{ material: { name: 'asc' } }, { materialId: 'asc' }],
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'ACCOMMODATION_UNIT_MATERIAL_ADDITIONS_UPDATED',
          targetType: 'ACCOMMODATION_UNIT_MATERIAL_ADDITION',
          targetId: accommodationUnitId,
          details: {
            materials: dto.materials.map((item) => ({
              materialId: item.materialId,
              quantity: item.quantity,
            })),
          },
          context,
        },
        tx,
      );
      return after;
    });
    return {
      accommodationUnitId,
      materials: records.map((record) => this.toAdditionResponse(record)),
    };
  }

  private assertUniqueMaterials(
    materials: ReadonlyArray<{ materialId: string }>,
  ) {
    if (
      new Set(materials.map((item) => item.materialId)).size !==
      materials.length
    ) {
      throw new BadRequestException('Each material may appear only once');
    }
  }

  private toTaskTypeResponse(
    record: TaskTypeRecord,
  ): HousekeepingTaskTypeResponseDto {
    return {
      id: record.id,
      code: record.code,
      name: record.name,
      description: record.description,
      defaultPriority: record.defaultPriority,
      includeRoomMaterials: record.includeRoomMaterials,
      isActive: record.isActive,
      isSystem: record.isSystem,
      materials: record.materials.map((item) => ({
        material: item.material,
        quantity: item.quantity.toString(),
      })),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toStandardResponse(record: StandardRecord) {
    return {
      material: record.material,
      quantity: record.quantity.toString(),
      unit: record.unit,
    };
  }

  private toAdditionResponse(record: AdditionRecord) {
    return {
      material: record.material,
      quantity: record.quantity.toString(),
      unit: record.material.unit,
    };
  }

  private taskTypeSnapshot(record: TaskTypeRecord): Prisma.InputJsonObject {
    return {
      id: record.id,
      code: record.code,
      name: record.name,
      description: record.description,
      defaultPriority: record.defaultPriority,
      includeRoomMaterials: record.includeRoomMaterials,
      isActive: record.isActive,
      isSystem: record.isSystem,
      materials: record.materials.map((item) => ({
        materialId: item.material.id,
        quantity: item.quantity.toString(),
      })),
    };
  }

  private throwIfUniqueConflict(error: unknown, message: string): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(message);
    }
  }
}
