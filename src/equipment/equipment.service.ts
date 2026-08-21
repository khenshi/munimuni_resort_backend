import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import {
  EquipmentAssetStatus,
  EquipmentTrackingMode,
  EquipmentTypeStatus,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateEquipmentCategoryDto,
  CreateEquipmentTypeDto,
  EquipmentCategoryListResponseDto,
  EquipmentCategoryResponseDto,
  EquipmentTypeListResponseDto,
  EquipmentTypeResponseDto,
  ListEquipmentCategoriesQueryDto,
  ListEquipmentTypesQueryDto,
  UpdateEquipmentCategoryDto,
  UpdateEquipmentTypeDto,
} from './dto/equipment.dto';

const categorySelect = {
  id: true,
  name: true,
  description: true,
  isActive: true,
  _count: { select: { types: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.EquipmentCategorySelect;

const typeSelect = {
  id: true,
  name: true,
  description: true,
  trackingMode: true,
  capacity: true,
  isRentable: true,
  rentalPrice: true,
  pricingMode: true,
  totalQuantity: true,
  unavailableQuantity: true,
  status: true,
  category: { select: { id: true, name: true, isActive: true } },
  _count: { select: { assets: true } },
  assets: {
    where: { status: EquipmentAssetStatus.AVAILABLE },
    select: { id: true },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.EquipmentTypeSelect;

type CategoryRecord = Prisma.EquipmentCategoryGetPayload<{
  select: typeof categorySelect;
}>;
type TypeRecord = Prisma.EquipmentTypeGetPayload<{ select: typeof typeSelect }>;

@Injectable()
export class EquipmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async createCategory(
    actor: AccessTokenPayload,
    dto: CreateEquipmentCategoryDto,
    context: SessionContext,
  ): Promise<EquipmentCategoryResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const record = await transaction.equipmentCategory.create({
          data: dto,
          select: categorySelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'EQUIPMENT_CATEGORY_CREATED',
            targetType: 'EQUIPMENT_CATEGORY',
            targetId: record.id,
            details: { after: this.categorySnapshot(record) },
            context,
          },
          transaction,
        );
        return this.toCategoryResponse(record);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Equipment category name is already in use',
      );
      throw error;
    }
  }

  async listCategories(
    query: ListEquipmentCategoriesQueryDto,
  ): Promise<EquipmentCategoryListResponseDto> {
    const where: Prisma.EquipmentCategoryWhereInput = {
      isActive: query.isActive,
      name: query.search
        ? { contains: query.search, mode: 'insensitive' }
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.equipmentCategory.findMany({
        where,
        select: categorySelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.equipmentCategory.count({ where }),
    ]);
    return this.paginated(
      records.map((record) => this.toCategoryResponse(record)),
      query,
      total,
    );
  }

  async getCategory(id: string): Promise<EquipmentCategoryResponseDto> {
    const record = await this.prisma.equipmentCategory.findUnique({
      where: { id },
      select: categorySelect,
    });
    if (!record) throw new NotFoundException('Equipment category not found');
    return this.toCategoryResponse(record);
  }

  async updateCategory(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateEquipmentCategoryDto,
    context: SessionContext,
  ): Promise<EquipmentCategoryResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const before = await transaction.equipmentCategory.findUnique({
          where: { id },
          select: categorySelect,
        });
        if (!before)
          throw new NotFoundException('Equipment category not found');
        if (dto.isActive === false && before.isActive) {
          const activeTypes = await transaction.equipmentType.count({
            where: { categoryId: id, status: EquipmentTypeStatus.ACTIVE },
          });
          if (activeTypes > 0) {
            throw new BadRequestException(
              'Deactivate equipment types before this category',
            );
          }
        }
        const after = await transaction.equipmentCategory.update({
          where: { id },
          data: dto,
          select: categorySelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'EQUIPMENT_CATEGORY_UPDATED',
            targetType: 'EQUIPMENT_CATEGORY',
            targetId: id,
            details: {
              before: this.categorySnapshot(before),
              after: this.categorySnapshot(after),
            },
            context,
          },
          transaction,
        );
        return this.toCategoryResponse(after);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Equipment category name is already in use',
      );
      throw error;
    }
  }

  async createType(
    actor: AccessTokenPayload,
    dto: CreateEquipmentTypeDto,
    context: SessionContext,
  ): Promise<EquipmentTypeResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.assertActiveCategory(transaction, dto.categoryId);
        const quantityTracked =
          dto.trackingMode === EquipmentTrackingMode.QUANTITY;
        const record = await transaction.equipmentType.create({
          data: {
            ...dto,
            rentalPrice: dto.rentalPrice,
            totalQuantity: quantityTracked ? 0 : null,
            unavailableQuantity: quantityTracked ? 0 : null,
            status: EquipmentTypeStatus.INACTIVE,
          },
          select: typeSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'EQUIPMENT_TYPE_CREATED',
            targetType: 'EQUIPMENT_TYPE',
            targetId: record.id,
            details: { after: this.typeSnapshot(record) },
            context,
          },
          transaction,
        );
        return this.toTypeResponse(record);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Equipment type name is already in use',
      );
      throw error;
    }
  }

  async listTypes(
    query: ListEquipmentTypesQueryDto,
  ): Promise<EquipmentTypeListResponseDto> {
    const where: Prisma.EquipmentTypeWhereInput = {
      categoryId: query.categoryId,
      trackingMode: query.trackingMode,
      status: query.status,
      name: query.search
        ? { contains: query.search, mode: 'insensitive' }
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.equipmentType.findMany({
        where,
        select: typeSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.equipmentType.count({ where }),
    ]);
    return this.paginated(
      records.map((record) => this.toTypeResponse(record)),
      query,
      total,
    );
  }

  async getType(id: string): Promise<EquipmentTypeResponseDto> {
    const record = await this.prisma.equipmentType.findUnique({
      where: { id },
      select: typeSelect,
    });
    if (!record) throw new NotFoundException('Equipment type not found');
    return this.toTypeResponse(record);
  }

  async updateType(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateEquipmentTypeDto,
    context: SessionContext,
  ): Promise<EquipmentTypeResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const before = await transaction.equipmentType.findUnique({
          where: { id },
          select: typeSelect,
        });
        if (!before) throw new NotFoundException('Equipment type not found');
        const categoryId = dto.categoryId ?? before.category.id;
        if (dto.categoryId || dto.status === EquipmentTypeStatus.ACTIVE) {
          await this.assertActiveCategory(transaction, categoryId);
        }
        const isRentable = dto.isRentable ?? before.isRentable;
        const rentalPrice =
          dto.isRentable === false
            ? null
            : dto.rentalPrice === undefined
              ? (before.rentalPrice?.toString() ?? null)
              : dto.rentalPrice;
        const pricingMode =
          dto.isRentable === false
            ? null
            : dto.pricingMode === undefined
              ? before.pricingMode
              : dto.pricingMode;
        this.assertRentalPolicy(isRentable, rentalPrice, pricingMode);
        if (
          dto.status === EquipmentTypeStatus.ACTIVE &&
          this.availableStock(before) === 0
        ) {
          throw new BadRequestException(
            'Equipment requires available stock before activation',
          );
        }
        const after = await transaction.equipmentType.update({
          where: { id },
          data: { ...dto, isRentable, rentalPrice, pricingMode },
          select: typeSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'EQUIPMENT_TYPE_UPDATED',
            targetType: 'EQUIPMENT_TYPE',
            targetId: id,
            details: {
              before: this.typeSnapshot(before),
              after: this.typeSnapshot(after),
            },
            context,
          },
          transaction,
        );
        return this.toTypeResponse(after);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Equipment type name is already in use',
      );
      throw error;
    }
  }

  private async assertActiveCategory(
    transaction: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const category = await transaction.equipmentCategory.findFirst({
      where: { id, isActive: true },
      select: { id: true },
    });
    if (!category)
      throw new BadRequestException(
        'Equipment category must exist and be active',
      );
  }

  private assertRentalPolicy(
    isRentable: boolean,
    rentalPrice: string | null,
    pricingMode: string | null,
  ): void {
    if (isRentable && (!rentalPrice || !pricingMode))
      throw new BadRequestException(
        'Rentable equipment requires a rental price and pricing mode',
      );
    if (!isRentable && (rentalPrice || pricingMode))
      throw new BadRequestException(
        'Non-rentable equipment cannot have rental pricing',
      );
  }

  private availableStock(record: TypeRecord): number {
    return record.trackingMode === EquipmentTrackingMode.INDIVIDUAL
      ? record.assets.length
      : (record.totalQuantity ?? 0) - (record.unavailableQuantity ?? 0);
  }

  private toCategoryResponse(
    record: CategoryRecord,
  ): EquipmentCategoryResponseDto {
    return {
      id: record.id,
      name: record.name,
      description: record.description,
      isActive: record.isActive,
      typeCount: record._count.types,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toTypeResponse(record: TypeRecord): EquipmentTypeResponseDto {
    const total =
      record.trackingMode === EquipmentTrackingMode.INDIVIDUAL
        ? record._count.assets
        : (record.totalQuantity ?? 0);
    const unavailable =
      record.trackingMode === EquipmentTrackingMode.INDIVIDUAL
        ? total - record.assets.length
        : (record.unavailableQuantity ?? 0);
    return {
      id: record.id,
      category: record.category,
      name: record.name,
      description: record.description,
      trackingMode: record.trackingMode,
      capacity: record.capacity,
      isRentable: record.isRentable,
      rentalPrice: record.rentalPrice?.toFixed(2) ?? null,
      pricingMode: record.pricingMode,
      status: record.status,
      stock: { total, unavailable, available: total - unavailable },
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private categorySnapshot(record: CategoryRecord): Prisma.InputJsonObject {
    return {
      name: record.name,
      description: record.description,
      isActive: record.isActive,
    };
  }

  private typeSnapshot(record: TypeRecord): Prisma.InputJsonObject {
    return {
      categoryId: record.category.id,
      name: record.name,
      description: record.description,
      trackingMode: record.trackingMode,
      capacity: record.capacity,
      isRentable: record.isRentable,
      rentalPrice: record.rentalPrice?.toFixed(2) ?? null,
      pricingMode: record.pricingMode,
      status: record.status,
    };
  }

  private paginated<T>(
    data: T[],
    query: { page: number; limit: number },
    total: number,
  ) {
    return {
      data,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  private throwIfUniqueConflict(error: unknown, message: string): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    )
      throw new ConflictException(message);
  }
}
