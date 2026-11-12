import { CatalogCacheService } from '../common/cache/catalog-cache.service';
import {
  assertUnitHasNoBlockingBookings,
  assertRemainingActiveUnits,
  lockPhysicalUnit,
} from './unit-booking-safety';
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
  AccommodationUnitBookingsResponseDto,
  CreateAccommodationTypeResponseDto,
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
  UpdateAccommodationTypeResponseDto,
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
  housekeepingTasks: {
    where: { status: { in: ['PENDING', 'IN_PROGRESS'] as const } },
    select: {
      id: true,
      source: true,
      status: true,
      priority: true,
      reservationId: true,
      assignedToStaffId: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    take: 1,
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AccommodationUnitSelect;

const unitBookingSelect = {
  id: true,
  startDate: true,
  endDate: true,
  reservationRequirement: {
    select: {
      reservation: {
        select: {
          id: true,
          bookingReference: true,
          status: true,
          packageName: true,
          contactFirstName: true,
          contactLastName: true,
          guestCount: true,
        },
      },
    },
  },
} satisfies Prisma.ReservationUnitAssignmentSelect;

const generatedUnitSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  status: true,
  accommodationType: {
    select: { id: true },
  },
} satisfies Prisma.AccommodationUnitSelect;

type AccommodationTypeRecord = Prisma.AccommodationTypeGetPayload<{
  select: typeof typeSelect;
}>;
type AccommodationUnitRecord = Prisma.AccommodationUnitGetPayload<{
  select: typeof unitSelect;
}>;
type UnitBookingRecord = Prisma.ReservationUnitAssignmentGetPayload<{
  select: typeof unitBookingSelect;
}>;
type GeneratedAccommodationUnitRecord = Prisma.AccommodationUnitGetPayload<{
  select: typeof generatedUnitSelect;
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
    private readonly cache: CatalogCacheService,
  ) {}

  async createAmenity(
    actor: AccessTokenPayload,
    dto: CreateAmenityDto,
    context: SessionContext,
  ): Promise<AmenityResponseDto> {
    try {
      return await this.cache.afterCommit(['accommodations'], () =>
        this.prisma.$transaction(async (transaction) => {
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
        }),
      );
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
      return await this.cache.afterCommit(['accommodations'], () =>
        this.prisma.$transaction(async (transaction) => {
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
        }),
      );
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error, 'Amenity name is already in use');
      throw error;
    }
  }

  async createType(
    actor: AccessTokenPayload,
    dto: CreateAccommodationTypeDto,
    context: SessionContext,
  ): Promise<CreateAccommodationTypeResponseDto> {
    if (dto.status === AccommodationTypeStatus.ACTIVE && !dto.unitGeneration) {
      throw new BadRequestException(
        'An active accommodation type requires generated active units',
      );
    }
    try {
      return await this.cache.afterCommit(['accommodations', 'packages'], () =>
        this.prisma.$transaction(
          async (transaction) => {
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
            const generatedUnits = [];
            if (dto.unitGeneration) {
              for (
                let sequence = 1;
                sequence <= dto.unitGeneration.count;
                sequence += 1
              ) {
                const unit = await transaction.accommodationUnit.create({
                  data: {
                    accommodationTypeId: type.id,
                    code: `${dto.unitGeneration.codePrefix}-${String(sequence).padStart(2, '0')}`,
                    name: `${dto.name} ${sequence}`,
                    status: AccommodationUnitStatus.ACTIVE,
                  },
                  select: generatedUnitSelect,
                });
                generatedUnits.push({
                  id: unit.id,
                  code: unit.code,
                  name: unit.name,
                  status: unit.status,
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
              }
            }
            const after = dto.unitGeneration
              ? await transaction.accommodationType.findUniqueOrThrow({
                  where: { id: type.id },
                  select: typeSelect,
                })
              : type;
            return {
              ...this.toTypeResponse(after),
              generatedUnits,
            };
          },
          { timeout: 30_000 },
        ),
      );
    } catch (error: unknown) {
      if (
        dto.unitGeneration &&
        this.isUniqueConflict(error) &&
        this.uniqueConflictMentions(error, 'code')
      ) {
        throw new ConflictException(
          'Accommodation unit code is already in use',
        );
      }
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
    return this.cache.read(
      'accommodations',
      [],
      PublicAccommodationTypeListResponseDto.schema,
      async () => {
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
      },
    );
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
  ): Promise<UpdateAccommodationTypeResponseDto> {
    try {
      return await this.cache.afterCommit(['accommodations', 'packages'], () =>
        this.prisma.$transaction(
          async (transaction) => {
            await transaction.$queryRaw(
              Prisma.sql`SELECT id FROM accommodation_types WHERE id = ${id}::uuid FOR UPDATE`,
            );
            const before = await transaction.accommodationType.findUnique({
              where: { id },
              select: typeSelect,
            });
            if (!before)
              throw new NotFoundException('Accommodation type not found');
            const existingUnits = dto.unitProvisioning
              ? await transaction.accommodationUnit.findMany({
                  where: { accommodationTypeId: id },
                  select: { code: true, name: true },
                  orderBy: [{ code: 'asc' }, { id: 'asc' }],
                })
              : [];
            const currentUnitCount = dto.unitProvisioning
              ? existingUnits.length
              : before._count.units;
            const unitsToCreate = dto.unitProvisioning
              ? dto.unitProvisioning.targetCount - currentUnitCount
              : 0;
            if (unitsToCreate < 0) {
              throw new ConflictException(
                'Number of physical units cannot be reduced automatically. Deactivate excess units manually because they may have booking, availability, maintenance, or audit history.',
              );
            }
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
              before.units.length === 0 &&
              unitsToCreate === 0
            ) {
              throw new BadRequestException(
                'An accommodation type requires an active unit before activation',
              );
            }
            if (dto.amenityIds) {
              await this.assertActiveAmenities(transaction, dto.amenityIds);
            }
            await transaction.accommodationType.update({
              where: { id },
              data: {
                name: dto.name,
                description: dto.description,
                maxGuests: dto.maxGuests,
                status: dto.status,
                amenities: dto.amenityIds
                  ? {
                      deleteMany: {},
                      create: dto.amenityIds.map((amenityId) => ({
                        amenityId,
                      })),
                    }
                  : undefined,
              },
              select: typeSelect,
            });
            const generatedUnits = [];
            if (dto.unitProvisioning && unitsToCreate > 0) {
              const effectiveName = dto.name ?? before.name;
              let sequence = this.nextGeneratedUnitSequence(
                existingUnits,
                effectiveName,
                dto.unitProvisioning.codePrefix,
              );
              for (let offset = 0; offset < unitsToCreate; offset += 1) {
                const code = `${dto.unitProvisioning.codePrefix}-${String(sequence).padStart(2, '0')}`;
                const name = `${effectiveName} ${sequence}`;
                if (code.length > 50) {
                  throw new BadRequestException(
                    'Generated unit codes must be at most 50 characters',
                  );
                }
                if (name.length > 100) {
                  throw new BadRequestException(
                    'Generated unit names must be at most 100 characters',
                  );
                }
                const unit = await transaction.accommodationUnit.create({
                  data: {
                    accommodationTypeId: id,
                    code,
                    name,
                    status: AccommodationUnitStatus.ACTIVE,
                  },
                  select: generatedUnitSelect,
                });
                generatedUnits.push({
                  id: unit.id,
                  code: unit.code,
                  name: unit.name,
                  status: unit.status,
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
                sequence += 1;
              }
            }
            const after = await transaction.accommodationType.findUniqueOrThrow(
              {
                where: { id },
                select: typeSelect,
              },
            );
            await this.audit.record(
              {
                actorUserId: actor.sub,
                action: 'ACCOMMODATION_TYPE_UPDATED',
                targetType: 'ACCOMMODATION_TYPE',
                targetId: id,
                details: {
                  before: this.typeSnapshot(before),
                  after: this.typeSnapshot(after),
                  ...(dto.status === 'INACTIVE' ? { reason: dto.reason } : {}),
                },
                context,
              },
              transaction,
            );
            return {
              ...this.toTypeResponse(after),
              generatedUnits,
            };
          },
          { timeout: 30_000 },
        ),
      );
    } catch (error: unknown) {
      if (
        dto.unitProvisioning &&
        this.isUniqueConflict(error) &&
        this.uniqueConflictMentions(error, 'code')
      ) {
        throw new ConflictException(
          'Accommodation unit code is already in use',
        );
      }
      this.throwIfUniqueConflict(
        error,
        'Accommodation type name is already in use',
      );
      throw error;
    }
  }

  private nextGeneratedUnitSequence(
    units: Array<{ code: string; name: string }>,
    typeName: string,
    codePrefix: string,
  ): number {
    const escapedPrefix = codePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedName = typeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const codePattern = new RegExp(`^${escapedPrefix}-(\\d+)$`, 'i');
    const namePattern = new RegExp(`^${escapedName} (\\d+)$`, 'i');
    let highest = 0;
    for (const unit of units) {
      const codeSequence = Number(codePattern.exec(unit.code)?.[1] ?? 0);
      const nameSequence = Number(namePattern.exec(unit.name)?.[1] ?? 0);
      highest = Math.max(highest, codeSequence, nameSequence);
    }
    return highest + 1;
  }

  async createUnit(
    actor: AccessTokenPayload,
    dto: CreateAccommodationUnitDto,
    context: SessionContext,
  ): Promise<AccommodationUnitResponseDto> {
    try {
      return await this.cache.afterCommit(['accommodations'], () =>
        this.prisma.$transaction(async (transaction) => {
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
        }),
      );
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

  async listUnitBookings(
    id: string,
  ): Promise<AccommodationUnitBookingsResponseDto> {
    const unit = await this.prisma.accommodationUnit.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!unit) throw new NotFoundException('Accommodation unit not found');

    const records = await this.prisma.reservationUnitAssignment.findMany({
      where: {
        accommodationUnitId: id,
        blocksAvailability: true,
        reservationRequirement: {
          reservation: {
            status: { in: ['CONFIRMED', 'CHECKED_IN'] },
          },
        },
      },
      select: unitBookingSelect,
      orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
    });

    return {
      data: records.map((record) => this.toUnitBookingResponse(record)),
    };
  }

  async updateUnit(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateAccommodationUnitDto,
    context: SessionContext,
  ): Promise<AccommodationUnitResponseDto> {
    try {
      return await this.cache.afterCommit(['accommodations'], () =>
        this.prisma.$transaction(async (transaction) => {
          const initial = await transaction.accommodationUnit.findUnique({
            where: { id },
            select: { accommodationTypeId: true },
          });
          if (!initial)
            throw new NotFoundException('Accommodation unit not found');
          await transaction.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-type:${initial.accommodationTypeId}`}, 0))::text AS lock`,
          );
          await lockPhysicalUnit(transaction, id);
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
            (dto.status !== undefined &&
              dto.status !== AccommodationUnitStatus.ACTIVE) ||
            (dto.accommodationTypeId !== undefined &&
              dto.accommodationTypeId !== before.accommodationType.id)
          ) {
            await assertUnitHasNoBlockingBookings(transaction, id);
          }
          if (removesActiveUnit)
            await assertRemainingActiveUnits(
              transaction,
              id,
              before.accommodationType.id,
              before.accommodationType.status,
            );
          const after = await transaction.accommodationUnit.update({
            where: { id },
            data: {
              accommodationTypeId: dto.accommodationTypeId,
              code: dto.code,
              name: dto.name,
              description: dto.description,
              status: dto.status,
            },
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
                ...(dto.status === 'INACTIVE' ? { reason: dto.reason } : {}),
              },
              context,
            },
            transaction,
          );
          return this.toUnitResponse(after);
        }),
      );
    } catch (error: unknown) {
      this.throwIfUniqueConflict(
        error,
        'Accommodation unit code is already in use',
      );
      throw error;
    }
  }

  async deleteUnit(
    actor: AccessTokenPayload,
    id: string,
    context: SessionContext,
  ): Promise<void> {
    await this.cache.afterCommit(['accommodations'], () =>
      this.prisma.$transaction(async (transaction) => {
        const before = await transaction.accommodationUnit.findUnique({
          where: { id },
          select: unitSelect,
        });
        if (!before)
          throw new NotFoundException('Accommodation unit not found');
        if (before.status === AccommodationUnitStatus.ACTIVE) {
          throw new BadRequestException(
            'Deactivate the accommodation unit before permanently deleting it',
          );
        }

        const [assignmentCount, occupancyCount] = await Promise.all([
          transaction.reservationUnitAssignment.count({
            where: { accommodationUnitId: id },
          }),
          transaction.reservationUnitOccupancy.count({
            where: { accommodationUnitId: id },
          }),
        ]);
        if (assignmentCount > 0 || occupancyCount > 0) {
          throw new ConflictException(
            'This accommodation unit cannot be deleted because it has reservation history or is currently occupied',
          );
        }

        await transaction.accommodationUnit.delete({ where: { id } });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'ACCOMMODATION_UNIT_DELETED',
            targetType: 'ACCOMMODATION_UNIT',
            targetId: id,
            details: { before: this.unitSnapshot(before) },
            context,
          },
          transaction,
        );
      }),
    );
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
    const { housekeepingTasks, ...unit } = record;
    const task = housekeepingTasks?.[0] ?? null;
    return {
      ...unit,
      accommodationType,
      images: images.map((image) => this.toImageResponse(image)),
      housekeepingStatus:
        task?.status === 'IN_PROGRESS' ? 'CLEANING' : task ? 'DIRTY' : 'CLEAN',
      housekeepingTask: task
        ? {
            ...task,
            status: task.status as 'PENDING' | 'IN_PROGRESS',
            createdAt: task.createdAt.toISOString(),
          }
        : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toUnitBookingResponse(
    record: UnitBookingRecord,
  ): AccommodationUnitBookingsResponseDto['data'][number] {
    const reservation = record.reservationRequirement?.reservation;
    if (!reservation) {
      throw new Error('Accommodation unit booking is missing its reservation');
    }
    return {
      id: reservation.id,
      bookingReference: reservation.bookingReference,
      status: reservation.status as 'CONFIRMED' | 'CHECKED_IN',
      packageName: reservation.packageName,
      guestName: `${reservation.contactFirstName} ${reservation.contactLastName}`,
      guestCount: reservation.guestCount,
      startDate: this.toDateString(record.startDate),
      endDate: this.toDateString(record.endDate),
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
    record: AccommodationUnitRecord | GeneratedAccommodationUnitRecord,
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

  private toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
  }

  private throwIfUniqueConflict(error: unknown, message: string): void {
    if (this.isUniqueConflict(error)) {
      throw new ConflictException(message);
    }
  }

  private isUniqueConflict(
    error: unknown,
  ): error is { code: 'P2002'; meta?: unknown } {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
  }

  private uniqueConflictMentions(
    error: { meta?: unknown },
    field: string,
  ): boolean {
    if (
      !error.meta ||
      typeof error.meta !== 'object' ||
      !('target' in error.meta)
    ) {
      return false;
    }
    const target = error.meta.target;
    return Array.isArray(target) && target.some((value) => value === field);
  }
}
