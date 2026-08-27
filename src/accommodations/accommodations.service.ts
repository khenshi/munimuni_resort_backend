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
  AccommodationTypeStatus,
  AccommodationUnitStatus,
} from '../generated/prisma/enums';
import { MediaImageResponseDto } from '../media/media.dto';
import { PrismaService } from '../prisma/prisma.service';
import {
  AccommodationTypeListResponseDto,
  AccommodationTypeResponseDto,
  AccommodationUnitListResponseDto,
  AccommodationUnitResponseDto,
  AmenityListResponseDto,
  AmenityResponseDto,
  CreateAccommodationTypeDto,
  CreateAccommodationUnitDto,
  CreateAmenityDto,
  ListAccommodationTypesQueryDto,
  ListAccommodationUnitsQueryDto,
  ListAmenitiesQueryDto,
  PublicAccommodationTypeListResponseDto,
  UpdateAccommodationTypeDto,
  UpdateAccommodationUnitDto,
  UpdateAmenityDto,
} from './dto/accommodations.dto';

const amenitySelect = {
  id: true,
  name: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AmenitySelect;

const mediaImageSelect = {
  id: true,
  secureUrl: true,
  width: true,
  height: true,
  format: true,
  altText: true,
  position: true,
  isCover: true,
} satisfies Prisma.AccommodationTypeImageSelect;

const typeSelect = {
  id: true,
  name: true,
  description: true,
  maxGuests: true,
  status: true,
  amenities: {
    select: { amenity: { select: amenitySelect } },
    orderBy: { amenity: { name: 'asc' as const } },
  },
  images: {
    select: mediaImageSelect,
    orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
  },
  _count: {
    select: {
      units: true,
    },
  },
  units: {
    where: { status: AccommodationUnitStatus.ACTIVE },
    select: { id: true },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AccommodationTypeSelect;

const unitSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  status: true,
  accommodationType: {
    select: {
      id: true,
      name: true,
      maxGuests: true,
      status: true,
      images: {
        select: mediaImageSelect,
        orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
      },
    },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AccommodationUnitSelect;

type AccommodationTypeRecord = Prisma.AccommodationTypeGetPayload<{
  select: typeof typeSelect;
}>;
type AccommodationUnitRecord = Prisma.AccommodationUnitGetPayload<{
  select: typeof unitSelect;
}>;
type AmenityRecord = Prisma.AmenityGetPayload<{ select: typeof amenitySelect }>;
type MediaImageRecord = Prisma.AccommodationTypeImageGetPayload<{
  select: typeof mediaImageSelect;
}>;

@Injectable()
export class AccommodationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async createAmenity(
    actor: AccessTokenPayload,
    dto: CreateAmenityDto,
    context: SessionContext,
  ): Promise<AmenityResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const amenity = await transaction.amenity.create({
          data: dto,
          select: amenitySelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'AMENITY_CREATED',
            targetType: 'AMENITY',
            targetId: amenity.id,
            details: { after: this.amenitySnapshot(amenity) },
            context,
          },
          transaction,
        );
        return this.toAmenityResponse(amenity);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error, 'Amenity name is already in use');
      throw error;
    }
  }

  async listAmenities(
    query: ListAmenitiesQueryDto,
  ): Promise<AmenityListResponseDto> {
    const where: Prisma.AmenityWhereInput = {
      isActive: query.isActive,
      name: query.search
        ? { contains: query.search, mode: 'insensitive' }
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.amenity.findMany({
        where,
        select: amenitySelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.amenity.count({ where }),
    ]);
    return this.paginated(
      records.map((record) => this.toAmenityResponse(record)),
      query,
      total,
    );
  }

  async updateAmenity(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateAmenityDto,
    context: SessionContext,
  ): Promise<AmenityResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const before = await transaction.amenity.findUnique({
          where: { id },
          select: amenitySelect,
        });
        if (!before) throw new NotFoundException('Amenity not found');
        const after = await transaction.amenity.update({
          where: { id },
          data: dto,
          select: amenitySelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'AMENITY_UPDATED',
            targetType: 'AMENITY',
            targetId: id,
            details: {
              before: this.amenitySnapshot(before),
              after: this.amenitySnapshot(after),
            },
            context,
          },
          transaction,
        );
        return this.toAmenityResponse(after);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error, 'Amenity name is already in use');
      throw error;
    }
  }

  async createType(
    actor: AccessTokenPayload,
    dto: CreateAccommodationTypeDto,
    context: SessionContext,
  ): Promise<AccommodationTypeResponseDto> {
    if (dto.status === AccommodationTypeStatus.ACTIVE) {
      throw new BadRequestException(
        'Create the type as inactive and add an active unit before activation',
      );
    }
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.assertActiveAmenities(transaction, dto.amenityIds);
        const type = await transaction.accommodationType.create({
          data: {
            name: dto.name,
            description: dto.description,
            maxGuests: dto.maxGuests,
            status: dto.status,
            amenities: {
              create: dto.amenityIds.map((amenityId) => ({ amenityId })),
            },
          },
          select: typeSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'ACCOMMODATION_TYPE_CREATED',
            targetType: 'ACCOMMODATION_TYPE',
            targetId: type.id,
            details: { after: this.typeSnapshot(type) },
            context,
          },
          transaction,
        );
        return this.toTypeResponse(type);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Accommodation type name is already in use',
      );
      throw error;
    }
  }

  async listTypes(
    query: ListAccommodationTypesQueryDto,
  ): Promise<AccommodationTypeListResponseDto> {
    const where: Prisma.AccommodationTypeWhereInput = {
      status: query.status,
      name: query.search
        ? { contains: query.search, mode: 'insensitive' }
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.accommodationType.findMany({
        where,
        select: typeSelect,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.accommodationType.count({ where }),
    ]);
    return this.paginated(
      records.map((record) => this.toTypeResponse(record)),
      query,
      total,
    );
  }

  async listPublicTypes(): Promise<PublicAccommodationTypeListResponseDto> {
    const records = await this.prisma.accommodationType.findMany({
      where: {
        status: AccommodationTypeStatus.ACTIVE,
        units: { some: { status: AccommodationUnitStatus.ACTIVE } },
      },
      select: typeSelect,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return {
      data: records.map((record) => ({
        ...this.toTypeResponse(record),
        amenities: record.amenities
          .filter(({ amenity }) => amenity.isActive)
          .map(({ amenity }) => this.toAmenityResponse(amenity)),
      })),
    };
  }

  async getType(id: string): Promise<AccommodationTypeResponseDto> {
    const type = await this.prisma.accommodationType.findUnique({
      where: { id },
      select: typeSelect,
    });
    if (!type) throw new NotFoundException('Accommodation type not found');
    return this.toTypeResponse(type);
  }

  async updateType(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateAccommodationTypeDto,
    context: SessionContext,
  ): Promise<AccommodationTypeResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const before = await transaction.accommodationType.findUnique({
          where: { id },
          select: typeSelect,
        });
        if (!before)
          throw new NotFoundException('Accommodation type not found');
        if (
          dto.status === AccommodationTypeStatus.INACTIVE &&
          before.status === AccommodationTypeStatus.ACTIVE
        ) {
          const activePackageCount = await transaction.package.count({
            where: {
              status: 'ACTIVE',
              requirements: { some: { accommodationTypeId: id } },
            },
          });
          if (activePackageCount > 0) {
            throw new BadRequestException(
              'Deactivate dependent packages before this accommodation type',
            );
          }
        }
        if (
          dto.status === AccommodationTypeStatus.ACTIVE &&
          before.units.length === 0
        ) {
          throw new BadRequestException(
            'An accommodation type requires an active unit before activation',
          );
        }
        if (dto.amenityIds) {
          await this.assertActiveAmenities(transaction, dto.amenityIds);
        }
        const after = await transaction.accommodationType.update({
          where: { id },
          data: {
            name: dto.name,
            description: dto.description,
            maxGuests: dto.maxGuests,
            status: dto.status,
            amenities: dto.amenityIds
              ? {
                  deleteMany: {},
                  create: dto.amenityIds.map((amenityId) => ({ amenityId })),
                }
              : undefined,
          },
          select: typeSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'ACCOMMODATION_TYPE_UPDATED',
            targetType: 'ACCOMMODATION_TYPE',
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
        'Accommodation type name is already in use',
      );
      throw error;
    }
  }

  async createUnit(
    actor: AccessTokenPayload,
    dto: CreateAccommodationUnitDto,
    context: SessionContext,
  ): Promise<AccommodationUnitResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.assertTypeExists(transaction, dto.accommodationTypeId);
        const unit = await transaction.accommodationUnit.create({
          data: dto,
          select: unitSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'ACCOMMODATION_UNIT_CREATED',
            targetType: 'ACCOMMODATION_UNIT',
            targetId: unit.id,
            details: { after: this.unitSnapshot(unit) },
            context,
          },
          transaction,
        );
        return this.toUnitResponse(unit);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Accommodation unit code is already in use',
      );
      throw error;
    }
  }

  async listUnits(
    query: ListAccommodationUnitsQueryDto,
  ): Promise<AccommodationUnitListResponseDto> {
    const where: Prisma.AccommodationUnitWhereInput = {
      accommodationTypeId: query.accommodationTypeId,
      status: query.status,
      OR: query.search
        ? [
            { code: { contains: query.search, mode: 'insensitive' } },
            { name: { contains: query.search, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.accommodationUnit.findMany({
        where,
        select: unitSelect,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.accommodationUnit.count({ where }),
    ]);
    return this.paginated(
      records.map((record) => this.toUnitResponse(record)),
      query,
      total,
    );
  }

  async getUnit(id: string): Promise<AccommodationUnitResponseDto> {
    const unit = await this.prisma.accommodationUnit.findUnique({
      where: { id },
      select: unitSelect,
    });
    if (!unit) throw new NotFoundException('Accommodation unit not found');
    return this.toUnitResponse(unit);
  }

  async updateUnit(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateAccommodationUnitDto,
    context: SessionContext,
  ): Promise<AccommodationUnitResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const before = await transaction.accommodationUnit.findUnique({
          where: { id },
          select: unitSelect,
        });
        if (!before)
          throw new NotFoundException('Accommodation unit not found');
        if (dto.accommodationTypeId) {
          await this.assertTypeExists(transaction, dto.accommodationTypeId);
        }
        const removesActiveUnit =
          before.status === AccommodationUnitStatus.ACTIVE &&
          ((dto.status !== undefined &&
            dto.status !== AccommodationUnitStatus.ACTIVE) ||
            (dto.accommodationTypeId !== undefined &&
              dto.accommodationTypeId !== before.accommodationType.id));
        if (
          removesActiveUnit &&
          before.accommodationType.status === AccommodationTypeStatus.ACTIVE
        ) {
          const otherActiveUnits = await transaction.accommodationUnit.count({
            where: {
              accommodationTypeId: before.accommodationType.id,
              status: AccommodationUnitStatus.ACTIVE,
              id: { not: id },
            },
          });
          if (otherActiveUnits === 0) {
            throw new BadRequestException(
              'An active accommodation type must retain at least one active unit',
            );
          }
          const activePackageRequirement =
            await transaction.packageAccommodationRequirement.aggregate({
              where: {
                accommodationTypeId: before.accommodationType.id,
                package: { status: 'ACTIVE' },
              },
              _max: { quantity: true },
            });
          const requiredQuantity = activePackageRequirement._max.quantity ?? 0;
          if (otherActiveUnits < requiredQuantity) {
            throw new BadRequestException(
              'Active packages require more usable units of this accommodation type',
            );
          }
        }
        const after = await transaction.accommodationUnit.update({
          where: { id },
          data: dto,
          select: unitSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'ACCOMMODATION_UNIT_UPDATED',
            targetType: 'ACCOMMODATION_UNIT',
            targetId: id,
            details: {
              before: this.unitSnapshot(before),
              after: this.unitSnapshot(after),
            },
            context,
          },
          transaction,
        );
        return this.toUnitResponse(after);
      });
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Accommodation unit code is already in use',
      );
      throw error;
    }
  }

  private async assertActiveAmenities(
    transaction: Prisma.TransactionClient,
    amenityIds: string[],
  ): Promise<void> {
    if (new Set(amenityIds).size !== amenityIds.length) {
      throw new BadRequestException('Amenity IDs must be unique');
    }
    if (amenityIds.length === 0) return;
    const count = await transaction.amenity.count({
      where: { id: { in: amenityIds }, isActive: true },
    });
    if (count !== amenityIds.length) {
      throw new BadRequestException('Every amenity must exist and be active');
    }
  }

  private async assertTypeExists(
    transaction: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    const type = await transaction.accommodationType.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!type)
      throw new BadRequestException('Accommodation type does not exist');
  }

  private toAmenityResponse(record: AmenityRecord): AmenityResponseDto {
    return {
      ...record,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toTypeResponse(
    record: AccommodationTypeRecord,
  ): AccommodationTypeResponseDto {
    return {
      id: record.id,
      name: record.name,
      description: record.description,
      maxGuests: record.maxGuests,
      status: record.status,
      amenities: record.amenities.map(({ amenity }) =>
        this.toAmenityResponse(amenity),
      ),
      images: record.images.map((image) => this.toImageResponse(image)),
      unitCount: record._count.units,
      activeUnitCount: record.units.length,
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

  private toUnitResponse(
    record: AccommodationUnitRecord,
  ): AccommodationUnitResponseDto {
    const { images, ...accommodationType } = record.accommodationType;
    return {
      ...record,
      accommodationType,
      images: images.map((image) => this.toImageResponse(image)),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private amenitySnapshot(record: AmenityRecord): Prisma.InputJsonObject {
    return {
      name: record.name,
      description: record.description,
      isActive: record.isActive,
    };
  }

  private typeSnapshot(
    record: AccommodationTypeRecord,
  ): Prisma.InputJsonObject {
    return {
      name: record.name,
      description: record.description,
      maxGuests: record.maxGuests,
      status: record.status,
      amenityIds: record.amenities.map(({ amenity }) => amenity.id),
    };
  }

  private unitSnapshot(
    record: AccommodationUnitRecord,
  ): Prisma.InputJsonObject {
    return {
      code: record.code,
      name: record.name,
      description: record.description,
      status: record.status,
      accommodationTypeId: record.accommodationType.id,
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
    ) {
      throw new ConflictException(message);
    }
  }
}
