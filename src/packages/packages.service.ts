import { CatalogCacheService } from '../common/cache/catalog-cache.service';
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
  PackagePricingMode,
  PackageStatus,
  PackageType,
} from '../generated/prisma/enums';
import { MediaImageResponseDto } from '../media/media.dto';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreatePackageDto,
  ListPackagesQueryDto,
  ListPublicPackagesQueryDto,
  PackageListResponseDto,
  PackageResponseDto,
  PublicPackageListResponseDto,
  PublicPackageResponseDto,
  UpdatePackageDto,
} from './dto/packages.dto';

const mediaImageSelect = {
  id: true,
  secureUrl: true,
  width: true,
  height: true,
  format: true,
  altText: true,
  position: true,
  isCover: true,
} satisfies Prisma.PackageImageSelect;

const packageSelect = {
  id: true,
  name: true,
  slug: true,
  shortDescription: true,
  description: true,
  type: true,
  pricingMode: true,
  basePrice: true,
  weekdayPricePerGuest: true,
  weekendPricePerGuest: true,
  includedGuests: true,
  maxGuests: true,
  status: true,
  requirements: {
    select: {
      quantity: true,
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
    },
    orderBy: { accommodationType: { name: 'asc' as const } },
  },
  inclusions: {
    select: { text: true },
    orderBy: { position: 'asc' as const },
  },
  images: {
    select: mediaImageSelect,
    orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PackageSelect;

type PackageRecord = Prisma.PackageGetPayload<{ select: typeof packageSelect }>;
type MediaImageRecord = Prisma.PackageImageGetPayload<{
  select: typeof mediaImageSelect;
}>;
type RequirementInput = {
  accommodationTypeId: string;
  quantity: number;
};
type PackageConfiguration = {
  type: PackageType;
  pricingMode: PackagePricingMode;
  basePrice: string | null;
  weekdayPricePerGuest: string | null;
  weekendPricePerGuest: string | null;
  includedGuests: number | null;
  maxGuests: number | null;
  status: PackageStatus;
  requirements: RequirementInput[];
};

@Injectable()
export class PackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cache: CatalogCacheService,
  ) {}

  async create(
    actor: AccessTokenPayload,
    dto: CreatePackageDto,
    context: SessionContext,
  ): Promise<PackageResponseDto> {
    try {
      return await this.cache.afterCommit(['packages'], () =>
        this.prisma.$transaction(async (transaction) => {
          await this.assertConfiguration(transaction, {
            type: dto.type,
            pricingMode: dto.pricingMode,
            basePrice: dto.basePrice ?? null,
            weekdayPricePerGuest: dto.weekdayPricePerGuest ?? null,
            weekendPricePerGuest: dto.weekendPricePerGuest ?? null,
            includedGuests: dto.includedGuests ?? null,
            maxGuests: dto.maxGuests ?? null,
            status: dto.status,
            requirements: dto.requirements,
          });
          const record = await transaction.package.create({
            data: {
              name: dto.name,
              slug: dto.slug,
              shortDescription: dto.shortDescription,
              description: dto.description,
              type: dto.type,
              pricingMode: dto.pricingMode,
              basePrice: dto.basePrice,
              weekdayPricePerGuest: dto.weekdayPricePerGuest,
              weekendPricePerGuest: dto.weekendPricePerGuest,
              includedGuests: dto.includedGuests,
              maxGuests: dto.maxGuests,
              status: dto.status,
              requirements: {
                create: dto.requirements,
              },
              inclusions: {
                create: dto.inclusions.map((text, position) => ({
                  text,
                  position,
                })),
              },
            },
            select: packageSelect,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'PACKAGE_CREATED',
              targetType: 'PACKAGE',
              targetId: record.id,
              details: { after: this.snapshot(record) },
              context,
            },
            transaction,
          );
          return this.toResponse(record);
        }),
      );
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error);
      throw error;
    }
  }

  async findAll(query: ListPackagesQueryDto): Promise<PackageListResponseDto> {
    const where: Prisma.PackageWhereInput = {
      type: query.type,
      status: query.status,
      OR: query.search
        ? [
            { name: { contains: query.search, mode: 'insensitive' } },
            { slug: { contains: query.search, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.package.findMany({
        where,
        select: packageSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.package.count({ where }),
    ]);
    return {
      data: records.map((record) => this.toResponse(record)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findOne(id: string): Promise<PackageResponseDto> {
    const record = await this.prisma.package.findUnique({
      where: { id },
      select: packageSelect,
    });
    if (!record) throw new NotFoundException('Package not found');
    return this.toResponse(record);
  }

  async findPublic(
    query: ListPublicPackagesQueryDto,
  ): Promise<PublicPackageListResponseDto> {
    return this.cache.read(
      'packages',
      [query.type ?? null, query.page, query.limit],
      PublicPackageListResponseDto.schema,
      async () => {
        const where = this.publicWhere(query.type);
        const [records, total] = await this.prisma.$transaction([
          this.prisma.package.findMany({
            where,
            select: packageSelect,
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
          }),
          this.prisma.package.count({ where }),
        ]);
        return {
          data: records.map((record) => this.toPublicResponse(record)),
          pagination: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: Math.ceil(total / query.limit),
          },
        };
      },
    );
  }

  async findPublicBySlug(slug: string): Promise<PublicPackageResponseDto> {
    return this.cache.read(
      'packages',
      [slug],
      PublicPackageResponseDto.schema,
      async () => {
        const record = await this.prisma.package.findFirst({
          where: { ...this.publicWhere(), slug },
          select: packageSelect,
        });
        if (!record) throw new NotFoundException('Package not found');
        return this.toPublicResponse(record);
      },
    );
  }

  async update(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdatePackageDto,
    context: SessionContext,
  ): Promise<PackageResponseDto> {
    try {
      return await this.cache.afterCommit(['packages'], () =>
        this.prisma.$transaction(async (transaction) => {
          const before = await transaction.package.findUnique({
            where: { id },
            select: packageSelect,
          });
          if (!before) throw new NotFoundException('Package not found');

          const requirements =
            dto.requirements ??
            before.requirements.map(({ accommodationType, quantity }) => ({
              accommodationTypeId: accommodationType.id,
              quantity,
            }));
          await this.assertConfiguration(transaction, {
            type: dto.type ?? before.type,
            pricingMode: dto.pricingMode ?? before.pricingMode,
            basePrice:
              dto.basePrice === undefined
                ? (before.basePrice?.toFixed(2) ?? null)
                : dto.basePrice,
            weekdayPricePerGuest:
              dto.weekdayPricePerGuest === undefined
                ? (before.weekdayPricePerGuest?.toFixed(2) ?? null)
                : dto.weekdayPricePerGuest,
            weekendPricePerGuest:
              dto.weekendPricePerGuest === undefined
                ? (before.weekendPricePerGuest?.toFixed(2) ?? null)
                : dto.weekendPricePerGuest,
            includedGuests:
              dto.includedGuests === undefined
                ? before.includedGuests
                : dto.includedGuests,
            maxGuests:
              dto.maxGuests === undefined ? before.maxGuests : dto.maxGuests,
            status: dto.status ?? before.status,
            requirements,
          });

          const after = await transaction.package.update({
            where: { id },
            data: {
              name: dto.name,
              slug: dto.slug,
              shortDescription: dto.shortDescription,
              description: dto.description,
              type: dto.type,
              pricingMode: dto.pricingMode,
              basePrice: dto.basePrice,
              weekdayPricePerGuest: dto.weekdayPricePerGuest,
              weekendPricePerGuest: dto.weekendPricePerGuest,
              includedGuests: dto.includedGuests,
              maxGuests: dto.maxGuests,
              status: dto.status,
              requirements: dto.requirements
                ? {
                    deleteMany: {},
                    create: dto.requirements,
                  }
                : undefined,
              inclusions: dto.inclusions
                ? {
                    deleteMany: {},
                    create: dto.inclusions.map((text, position) => ({
                      text,
                      position,
                    })),
                  }
                : undefined,
            },
            select: packageSelect,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'PACKAGE_UPDATED',
              targetType: 'PACKAGE',
              targetId: id,
              details: {
                before: this.snapshot(before),
                after: this.snapshot(after),
                ...(dto.status === 'INACTIVE' ? { reason: dto.reason } : {}),
              },
              context,
            },
            transaction,
          );
          return this.toResponse(after);
        }),
      );
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error);
      throw error;
    }
  }

  private async assertConfiguration(
    transaction: Prisma.TransactionClient,
    configuration: PackageConfiguration,
  ): Promise<void> {
    const {
      type,
      pricingMode,
      basePrice,
      weekdayPricePerGuest,
      weekendPricePerGuest,
      includedGuests,
      maxGuests,
      status,
      requirements,
    } = configuration;
    if (
      maxGuests !== null &&
      includedGuests !== null &&
      includedGuests > maxGuests
    ) {
      throw new BadRequestException(
        'Included guests cannot exceed maximum guests',
      );
    }
    if (
      new Set(requirements.map((item) => item.accommodationTypeId)).size !==
      requirements.length
    ) {
      throw new BadRequestException(
        'Each accommodation type may appear only once',
      );
    }
    if (type === PackageType.DAY_TOUR) {
      if (maxGuests !== null) {
        throw new BadRequestException(
          'Day-tour packages use the shared daily capacity',
        );
      }
      if (pricingMode === PackagePricingMode.PER_PERSON) {
        if (basePrice !== null) {
          throw new BadRequestException(
            'Basic day tours use weekday and weekend guest prices',
          );
        }
        if (weekdayPricePerGuest === null || weekendPricePerGuest === null) {
          throw new BadRequestException(
            'Basic day tours require weekday and weekend guest prices',
          );
        }
        if (includedGuests !== null) {
          throw new BadRequestException(
            'Per-person day tours do not use included guests',
          );
        }
      } else {
        if (basePrice === null) {
          throw new BadRequestException(
            'Fixed day-tour packages require a base price',
          );
        }
        if (includedGuests === null) {
          throw new BadRequestException(
            'Fixed day-tour packages require a good-for guest count',
          );
        }
        if (weekdayPricePerGuest !== null || weekendPricePerGuest !== null) {
          throw new BadRequestException(
            'Fixed packages use the Basic Day Tour price for extra guests',
          );
        }
      }
    } else {
      if (basePrice === null) {
        throw new BadRequestException(
          'Overnight packages require a base price',
        );
      }
      if (pricingMode !== PackagePricingMode.FIXED) {
        throw new BadRequestException('Overnight packages use fixed pricing');
      }
      if (includedGuests !== null) {
        throw new BadRequestException(
          'Overnight guests do not pay an entrance fee',
        );
      }
      if (maxGuests === null) {
        throw new BadRequestException(
          'Overnight packages require a maximum guest count',
        );
      }
      if (weekdayPricePerGuest !== null || weekendPricePerGuest !== null) {
        throw new BadRequestException(
          'Overnight packages do not charge entrance prices',
        );
      }
      if (requirements.length === 0) {
        throw new BadRequestException(
          'Overnight packages require accommodation',
        );
      }
    }

    if (requirements.length === 0) return;

    const accommodationTypes = await transaction.accommodationType.findMany({
      where: {
        id: { in: requirements.map((item) => item.accommodationTypeId) },
      },
      select: {
        id: true,
        name: true,
        maxGuests: true,
        status: true,
        _count: {
          select: {
            units: { where: { status: AccommodationUnitStatus.ACTIVE } },
          },
        },
      },
    });
    if (accommodationTypes.length !== requirements.length) {
      throw new BadRequestException('Every accommodation type must exist');
    }

    let totalCapacity = 0;
    for (const requirement of requirements) {
      const accommodationType = accommodationTypes.find(
        ({ id }) => id === requirement.accommodationTypeId,
      );
      if (!accommodationType) {
        throw new BadRequestException('Every accommodation type must exist');
      }
      totalCapacity += accommodationType.maxGuests * requirement.quantity;
      if (
        status === PackageStatus.ACTIVE &&
        (accommodationType.status !== AccommodationTypeStatus.ACTIVE ||
          accommodationType._count.units < requirement.quantity)
      ) {
        throw new BadRequestException(
          `Active package requirement is unavailable: ${accommodationType.name}`,
        );
      }
    }
    if (maxGuests !== null && maxGuests > totalCapacity) {
      throw new BadRequestException(
        'Maximum guests exceed accommodation capacity',
      );
    }
  }

  private toResponse(record: PackageRecord): PackageResponseDto {
    return {
      id: record.id,
      name: record.name,
      slug: record.slug,
      shortDescription: record.shortDescription,
      description: record.description,
      type: record.type,
      pricingMode: record.pricingMode,
      basePrice: record.basePrice?.toFixed(2) ?? null,
      weekdayPricePerGuest: record.weekdayPricePerGuest?.toFixed(2) ?? null,
      weekendPricePerGuest: record.weekendPricePerGuest?.toFixed(2) ?? null,
      includedGuests: record.includedGuests,
      maxGuests: record.maxGuests,
      status: record.status,
      requirements: record.requirements.map(
        ({ accommodationType, quantity }) => ({
          accommodationType: {
            id: accommodationType.id,
            name: accommodationType.name,
            maxGuests: accommodationType.maxGuests,
            status: accommodationType.status,
            images: accommodationType.images.map((image) =>
              this.toImageResponse(image),
            ),
          },
          quantity,
        }),
      ),
      inclusions: record.inclusions.map(({ text }) => text),
      images: record.images.map((image) => this.toImageResponse(image)),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private toPublicResponse(record: PackageRecord): PublicPackageResponseDto {
    const response = this.toResponse(record);
    return {
      id: response.id,
      name: response.name,
      slug: response.slug,
      shortDescription: response.shortDescription,
      description: response.description,
      type: response.type,
      pricingMode: response.pricingMode,
      basePrice: response.basePrice,
      weekdayPricePerGuest: response.weekdayPricePerGuest,
      weekendPricePerGuest: response.weekendPricePerGuest,
      includedGuests: response.includedGuests,
      maxGuests: response.maxGuests,
      requirements: response.requirements.map(
        ({ accommodationType, quantity }) => ({
          accommodationType: {
            id: accommodationType.id,
            name: accommodationType.name,
            maxGuests: accommodationType.maxGuests,
            images: accommodationType.images,
          },
          quantity,
        }),
      ),
      inclusions: response.inclusions,
      images: response.images,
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

  private publicWhere(type?: PackageType): Prisma.PackageWhereInput {
    return {
      type,
      status: PackageStatus.ACTIVE,
      requirements: {
        every: {
          accommodationType: { status: AccommodationTypeStatus.ACTIVE },
        },
      },
    };
  }

  private snapshot(record: PackageRecord): Prisma.InputJsonObject {
    return {
      name: record.name,
      slug: record.slug,
      type: record.type,
      pricingMode: record.pricingMode,
      basePrice: record.basePrice?.toFixed(2) ?? null,
      weekdayPricePerGuest: record.weekdayPricePerGuest?.toFixed(2) ?? null,
      weekendPricePerGuest: record.weekendPricePerGuest?.toFixed(2) ?? null,
      includedGuests: record.includedGuests,
      maxGuests: record.maxGuests,
      status: record.status,
      requirements: record.requirements.map(
        ({ accommodationType, quantity }) => ({
          accommodationTypeId: accommodationType.id,
          quantity,
        }),
      ),
      inclusions: record.inclusions.map(({ text }) => text),
    };
  }

  private throwIfUniqueConflict(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    ) {
      throw new ConflictException('Package name or slug is already in use');
    }
  }
}
