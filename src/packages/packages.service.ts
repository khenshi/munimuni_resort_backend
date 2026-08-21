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

const packageSelect = {
  id: true,
  name: true,
  slug: true,
  shortDescription: true,
  description: true,
  type: true,
  pricingMode: true,
  basePrice: true,
  includedGuests: true,
  maxGuests: true,
  status: true,
  requirements: {
    select: {
      quantity: true,
      accommodationType: {
        select: { id: true, name: true, maxGuests: true, status: true },
      },
    },
    orderBy: { accommodationType: { name: 'asc' as const } },
  },
  inclusions: {
    select: { text: true },
    orderBy: { position: 'asc' as const },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PackageSelect;

type PackageRecord = Prisma.PackageGetPayload<{ select: typeof packageSelect }>;
type RequirementInput = {
  accommodationTypeId: string;
  quantity: number;
};
type PackageConfiguration = {
  type: PackageType;
  pricingMode: PackagePricingMode;
  includedGuests: number | null;
  maxGuests: number;
  status: PackageStatus;
  requirements: RequirementInput[];
};

@Injectable()
export class PackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(
    actor: AccessTokenPayload,
    dto: CreatePackageDto,
    context: SessionContext,
  ): Promise<PackageResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.assertConfiguration(transaction, {
          type: dto.type,
          pricingMode: dto.pricingMode,
          includedGuests: dto.includedGuests ?? null,
          maxGuests: dto.maxGuests,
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
      });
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
  }

  async findPublicBySlug(slug: string): Promise<PublicPackageResponseDto> {
    const record = await this.prisma.package.findFirst({
      where: { ...this.publicWhere(), slug },
      select: packageSelect,
    });
    if (!record) throw new NotFoundException('Package not found');
    return this.toPublicResponse(record);
  }

  async update(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdatePackageDto,
    context: SessionContext,
  ): Promise<PackageResponseDto> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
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
          includedGuests:
            dto.includedGuests === undefined
              ? before.includedGuests
              : dto.includedGuests,
          maxGuests: dto.maxGuests ?? before.maxGuests,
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
            },
            context,
          },
          transaction,
        );
        return this.toResponse(after);
      });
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
      includedGuests,
      maxGuests,
      status,
      requirements,
    } = configuration;
    if (includedGuests !== null && includedGuests > maxGuests) {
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
      if (pricingMode !== PackagePricingMode.PER_PERSON) {
        throw new BadRequestException(
          'Day-tour packages use per-person pricing',
        );
      }
      if (includedGuests !== null) {
        throw new BadRequestException(
          'Per-person day tours do not use included guests',
        );
      }
      if (requirements.length > 0) {
        throw new BadRequestException(
          'Basic day tours cannot contain accommodation requirements',
        );
      }
      return;
    }

    if (pricingMode !== PackagePricingMode.FIXED) {
      throw new BadRequestException('Overnight packages use fixed pricing');
    }
    if (includedGuests === null) {
      throw new BadRequestException(
        'Overnight packages require an included guest count',
      );
    }
    if (requirements.length === 0) {
      throw new BadRequestException('Overnight packages require accommodation');
    }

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
    if (maxGuests > totalCapacity) {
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
      basePrice: record.basePrice.toFixed(2),
      includedGuests: record.includedGuests,
      maxGuests: record.maxGuests,
      status: record.status,
      requirements: record.requirements.map(
        ({ accommodationType, quantity }) => ({
          accommodationType,
          quantity,
        }),
      ),
      inclusions: record.inclusions.map(({ text }) => text),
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
      includedGuests: response.includedGuests,
      maxGuests: response.maxGuests,
      requirements: response.requirements.map(
        ({ accommodationType, quantity }) => ({
          accommodationType: {
            id: accommodationType.id,
            name: accommodationType.name,
            maxGuests: accommodationType.maxGuests,
          },
          quantity,
        }),
      ),
      inclusions: response.inclusions,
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
      basePrice: record.basePrice.toFixed(2),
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
