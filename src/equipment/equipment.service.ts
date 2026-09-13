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
import {
  lockEquipmentTypes,
  outstandingRentalQuantity,
} from '../equipment-rentals/rental-inventory';
import { MediaImageResponseDto } from '../media/media.dto';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateEquipmentCategoryDto,
  CreateEquipmentAssetDto,
  CreateEquipmentTypeDto,
  EquipmentAssetListResponseDto,
  EquipmentAssetResponseDto,
  EquipmentCategoryListResponseDto,
  EquipmentCategoryResponseDto,
  EquipmentTypeListResponseDto,
  EquipmentTypeResponseDto,
  ListEquipmentCategoriesQueryDto,
  ListEquipmentAssetsQueryDto,
  ListEquipmentTypesQueryDto,
  UpdateEquipmentCategoryDto,
  UpdateEquipmentAssetDto,
  UpdateEquipmentStockDto,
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

const mediaImageSelect = {
  id: true,
  secureUrl: true,
  width: true,
  height: true,
  format: true,
  altText: true,
  position: true,
  isCover: true,
} satisfies Prisma.EquipmentTypeImageSelect;

const typeSelect = {
  id: true,
  name: true,
  description: true,
  trackingMode: true,
  capacity: true,
  isRentable: true,
  rentalIntervalMinutes: true,
  rentalPrice: true,
  rentals: {
    where: { status: 'ISSUED' },
    select: { quantity: true, returnedQuantity: true },
  },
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
  images: {
    select: mediaImageSelect,
    orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.EquipmentTypeSelect;

type CategoryRecord = Prisma.EquipmentCategoryGetPayload<{
  select: typeof categorySelect;
}>;
type TypeRecord = Prisma.EquipmentTypeGetPayload<{ select: typeof typeSelect }>;

const assetSelect = {
  id: true,
  code: true,
  condition: true,
  status: true,
  notes: true,
  equipmentType: {
    select: {
      id: true,
      name: true,
      trackingMode: true,
      status: true,
      images: {
        select: mediaImageSelect,
        orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
      },
    },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.EquipmentAssetSelect;

type AssetRecord = Prisma.EquipmentAssetGetPayload<{
  select: typeof assetSelect;
}>;
type MediaImageRecord = Prisma.EquipmentTypeImageGetPayload<{
  select: typeof mediaImageSelect;
}>;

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
            rentalIntervalMinutes: dto.rentalIntervalMinutes ?? null,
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
        await transaction.$queryRaw`SELECT id FROM equipment_types WHERE id = ${id}::uuid FOR UPDATE`;
        const before = await transaction.equipmentType.findUnique({
          where: { id },
          select: typeSelect,
        });
        if (!before) throw new NotFoundException('Equipment type not found');
        if (dto.status === 'INACTIVE' || dto.isRentable === false) {
          if ((await outstandingRentalQuantity(transaction, id)) > 0)
            throw new ConflictException(
              'Return outstanding equipment before deactivating rental availability',
            );
        }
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
        const rentalIntervalMinutes =
          pricingMode !== 'PER_INTERVAL'
            ? null
            : dto.rentalIntervalMinutes === undefined
              ? before.rentalIntervalMinutes
              : dto.rentalIntervalMinutes;
        if (dto.rentalIntervalMinutes != null && pricingMode !== 'PER_INTERVAL')
          throw new BadRequestException('Minutes require interval pricing');
        if (pricingMode === 'PER_INTERVAL' && !rentalIntervalMinutes)
          throw new BadRequestException('Interval pricing requires minutes');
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
          data: {
            ...dto,
            isRentable,
            rentalPrice,
            pricingMode,
            rentalIntervalMinutes,
          },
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

  async updateStock(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateEquipmentStockDto,
    context: SessionContext,
  ): Promise<EquipmentTypeResponseDto> {
    return this.prisma.$transaction(async (transaction) => {
      await lockEquipmentTypes(transaction, [id]);
      const before = await transaction.equipmentType.findUnique({
        where: { id },
        select: typeSelect,
      });
      if (!before) throw new NotFoundException('Equipment type not found');
      if (before.trackingMode !== EquipmentTrackingMode.QUANTITY) {
        throw new BadRequestException(
          'Stock counts can only be updated for quantity-tracked equipment',
        );
      }
      const available = dto.totalQuantity - dto.unavailableQuantity;
      if (before.status === EquipmentTypeStatus.ACTIVE && available === 0) {
        throw new BadRequestException(
          'Active equipment must retain available stock',
        );
      }
      if (available < (await outstandingRentalQuantity(transaction, id)))
        throw new ConflictException(
          'Usable stock cannot be lower than outstanding rental quantity',
        );
      const after = await transaction.equipmentType.update({
        where: { id },
        data: dto,
        select: typeSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'EQUIPMENT_STOCK_UPDATED',
          targetType: 'EQUIPMENT_TYPE',
          targetId: id,
          details: {
            before: this.stockSnapshot(before),
            after: this.stockSnapshot(after),
          },
          context,
        },
        transaction,
      );
      return this.toTypeResponse(after);
    });
  }

  async createAsset(
    actor: AccessTokenPayload,
    dto: CreateEquipmentAssetDto,
    context: SessionContext,
  ): Promise<EquipmentAssetResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.assertIndividualType(transaction, dto.equipmentTypeId);
        this.assertAssetState(dto.condition, dto.status);
        const record = await transaction.equipmentAsset.create({
          data: dto,
          select: assetSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'EQUIPMENT_ASSET_CREATED',
            targetType: 'EQUIPMENT_ASSET',
            targetId: record.id,
            details: { after: this.assetSnapshot(record) },
            context,
          },
          transaction,
        );
        return this.toAssetResponse(record);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Equipment asset code is already in use',
      );
      throw error;
    }
  }

  async listAssets(
    query: ListEquipmentAssetsQueryDto,
  ): Promise<EquipmentAssetListResponseDto> {
    const where: Prisma.EquipmentAssetWhereInput = {
      equipmentTypeId: query.equipmentTypeId,
      condition: query.condition,
      status: query.status,
      code: query.search
        ? { contains: query.search, mode: 'insensitive' }
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.equipmentAsset.findMany({
        where,
        select: assetSelect,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.equipmentAsset.count({ where }),
    ]);
    return this.paginated(
      records.map((record) => this.toAssetResponse(record)),
      query,
      total,
    );
  }

  async getAsset(id: string): Promise<EquipmentAssetResponseDto> {
    const record = await this.prisma.equipmentAsset.findUnique({
      where: { id },
      select: assetSelect,
    });
    if (!record) throw new NotFoundException('Equipment asset not found');
    return this.toAssetResponse(record);
  }

  async updateAsset(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateEquipmentAssetDto,
    context: SessionContext,
  ): Promise<EquipmentAssetResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        let before = await transaction.equipmentAsset.findUnique({
          where: { id },
          select: assetSelect,
        });
        if (!before) throw new NotFoundException('Equipment asset not found');
        const originalTypeId = before.equipmentType.id;
        await lockEquipmentTypes(transaction, [
          originalTypeId,
          dto.equipmentTypeId ?? originalTypeId,
        ]);
        await transaction.$queryRaw`SELECT id FROM equipment_assets WHERE id = ${id}::uuid FOR UPDATE`;
        before = await transaction.equipmentAsset.findUnique({
          where: { id },
          select: assetSelect,
        });
        if (!before) throw new NotFoundException('Equipment asset not found');
        if (before.equipmentType.id !== originalTypeId)
          throw new ConflictException('Asset type changed; refresh and retry');
        const occupied =
          await transaction.equipmentRentalAssetOccupancy.findUnique({
            where: { equipmentAssetId: id },
            select: { rentalId: true },
          });
        if (
          occupied &&
          (dto.status !== undefined ||
            dto.condition !== undefined ||
            dto.equipmentTypeId !== undefined ||
            dto.code !== undefined)
        )
          throw new ConflictException(
            'Return rented equipment before changing its identity, condition or status',
          );
        if (
          dto.equipmentTypeId &&
          dto.equipmentTypeId !== originalTypeId &&
          (await transaction.equipmentRentalAssetAssignment.findFirst({
            where: { equipmentAssetId: id },
            select: { rentalId: true },
          }))
        )
          throw new ConflictException(
            'Equipment with rental history cannot change type',
          );
        if (dto.equipmentTypeId) {
          await this.assertIndividualType(transaction, dto.equipmentTypeId);
        }
        const condition = dto.condition ?? before.condition;
        const status = dto.status ?? before.status;
        this.assertAssetState(condition, status);
        const removesAvailableAsset =
          before.status === EquipmentAssetStatus.AVAILABLE &&
          (status !== EquipmentAssetStatus.AVAILABLE ||
            (dto.equipmentTypeId !== undefined &&
              dto.equipmentTypeId !== before.equipmentType.id));
        if (
          removesAvailableAsset &&
          before.equipmentType.status === EquipmentTypeStatus.ACTIVE
        ) {
          const otherAvailable = await transaction.equipmentAsset.count({
            where: {
              equipmentTypeId: before.equipmentType.id,
              status: EquipmentAssetStatus.AVAILABLE,
              id: { not: id },
            },
          });
          if (otherAvailable === 0) {
            throw new BadRequestException(
              'Active equipment must retain an available asset',
            );
          }
        }
        const after = await transaction.equipmentAsset.update({
          where: { id },
          data: dto,
          select: assetSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'EQUIPMENT_ASSET_UPDATED',
            targetType: 'EQUIPMENT_ASSET',
            targetId: id,
            details: {
              before: this.assetSnapshot(before),
              after: this.assetSnapshot(after),
            },
            context,
          },
          transaction,
        );
        return this.toAssetResponse(after);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Equipment asset code is already in use',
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

  private async assertIndividualType(
    transaction: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const type = await transaction.equipmentType.findUnique({
      where: { id },
      select: { trackingMode: true },
    });
    if (!type) throw new BadRequestException('Equipment type does not exist');
    if (type.trackingMode !== EquipmentTrackingMode.INDIVIDUAL) {
      throw new BadRequestException(
        'Assets can only belong to individually tracked equipment',
      );
    }
  }

  private assertAssetState(condition: string, status: string): void {
    if (condition === 'DAMAGED' && status === EquipmentAssetStatus.AVAILABLE) {
      throw new BadRequestException('Damaged equipment cannot be available');
    }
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
    const rented = (record.rentals ?? []).reduce(
      (sum, row) => sum + row.quantity - row.returnedQuantity,
      0,
    );
    return {
      id: record.id,
      category: record.category,
      name: record.name,
      description: record.description,
      trackingMode: record.trackingMode,
      capacity: record.capacity,
      isRentable: record.isRentable,
      rentalPrice: record.rentalPrice?.toFixed(2) ?? null,
      rentalIntervalMinutes: record.rentalIntervalMinutes ?? null,
      pricingMode: record.pricingMode,
      status: record.status,
      images: record.images.map((image) => this.toImageResponse(image)),
      stock: {
        total,
        unavailable,
        rented,
        available: Math.max(total - unavailable - rented, 0),
      },
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toAssetResponse(record: AssetRecord): EquipmentAssetResponseDto {
    const { images, ...equipmentType } = record.equipmentType;
    return {
      ...record,
      equipmentType,
      images: images.map((image) => this.toImageResponse(image)),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toImageResponse(image: MediaImageRecord): MediaImageResponseDto {
    return {
      id: image.id,
      url: image.secureUrl,
      width: image.width,
      height: image.height,
      format: image.format,
      altText: image.altText,
      position: image.position,
      isCover: image.isCover,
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
      rentalIntervalMinutes: record.rentalIntervalMinutes ?? null,
      pricingMode: record.pricingMode,
      status: record.status,
    };
  }

  private stockSnapshot(record: TypeRecord): Prisma.InputJsonObject {
    return {
      totalQuantity: record.totalQuantity,
      unavailableQuantity: record.unavailableQuantity,
      availableQuantity: this.availableStock(record),
    };
  }

  private assetSnapshot(record: AssetRecord): Prisma.InputJsonObject {
    return {
      equipmentTypeId: record.equipmentType.id,
      code: record.code,
      condition: record.condition,
      status: record.status,
      notes: record.notes,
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
