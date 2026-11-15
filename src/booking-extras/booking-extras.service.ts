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
  BookingExtraEffect,
  BookingExtraPricingMode,
  BookingExtraStatus,
  PackageType,
} from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  BookingExtraListResponseDto,
  BookingExtraResponseDto,
  CreateBookingExtraDto,
  ListBookingExtrasQueryDto,
  PublicBookingExtraListResponseDto,
  UpdateBookingExtraDto,
} from './dto/booking-extras.dto';

const select = {
  id: true,
  name: true,
  slug: true,
  description: true,
  status: true,
  applicablePackageTypes: {
    select: { packageType: true },
    orderBy: { packageType: 'asc' },
  },
  pricingMode: true,
  price: true,
  maxQuantity: true,
  effect: true,
  earlyCheckInTime: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BookingExtraSelect;
type Record = Prisma.BookingExtraGetPayload<{ select: typeof select }>;
type Configuration = {
  applicablePackageTypes: PackageType[];
  pricingMode: BookingExtraPricingMode;
  maxQuantity?: number | null;
  effect: BookingExtraEffect;
  earlyCheckInTime?: string | null;
};

function slugFromName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160)
    .replace(/-+$/g, '');

  return slug || 'booking-extra';
}

@Injectable()
export class BookingExtrasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cache: CatalogCacheService,
  ) {}

  async create(
    actor: AccessTokenPayload,
    dto: CreateBookingExtraDto,
    context: SessionContext,
  ): Promise<BookingExtraResponseDto> {
    try {
      return await this.cache.afterCommit(['extras'], () =>
        this.prisma.$transaction(async (transaction) => {
          await this.assertConfiguration(transaction, dto);
          const slug = await this.nextSlug(transaction, dto.name);
          const { applicablePackageTypes, ...data } = dto;
          const record = await transaction.bookingExtra.create({
            data: {
              ...data,
              slug,
              applicablePackageTypes: {
                create: applicablePackageTypes.map((packageType) => ({
                  packageType,
                })),
              },
            },
            select,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'BOOKING_EXTRA_CREATED',
              targetType: 'BOOKING_EXTRA',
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

  async findAll(
    query: ListBookingExtrasQueryDto,
  ): Promise<BookingExtraListResponseDto> {
    const where: Prisma.BookingExtraWhereInput = {
      status: query.status,
      applicablePackageTypes: query.packageType
        ? { some: { packageType: query.packageType } }
        : undefined,
      OR: query.search
        ? [
            { name: { contains: query.search, mode: 'insensitive' } },
            { slug: { contains: query.search, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.bookingExtra.findMany({
        where,
        select,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.bookingExtra.count({ where }),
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

  async findOne(id: string): Promise<BookingExtraResponseDto> {
    const record = await this.prisma.bookingExtra.findUnique({
      where: { id },
      select,
    });
    if (!record) throw new NotFoundException('Booking extra not found');
    return this.toResponse(record);
  }

  async findPublic(
    packageType: PackageType,
  ): Promise<PublicBookingExtraListResponseDto> {
    return this.cache.read(
      'extras',
      [packageType],
      PublicBookingExtraListResponseDto.schema,
      async () => {
        const records = await this.prisma.bookingExtra.findMany({
          where: {
            status: BookingExtraStatus.ACTIVE,
            applicablePackageTypes: { some: { packageType } },
          },
          select,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        });
        return {
          data: records.map((record) => ({
            id: record.id,
            name: record.name,
            slug: record.slug,
            description: record.description,
            applicablePackageTypes: this.packageTypes(record),
            pricingMode: record.pricingMode,
            price: record.price.toFixed(2),
            maxQuantity: record.maxQuantity,
            effect: record.effect,
            earlyCheckInTime: record.earlyCheckInTime,
          })),
        };
      },
    );
  }

  async update(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateBookingExtraDto,
    context: SessionContext,
  ): Promise<BookingExtraResponseDto> {
    try {
      return await this.cache.afterCommit(['extras'], () =>
        this.prisma.$transaction(async (transaction) => {
          const before = await transaction.bookingExtra.findUnique({
            where: { id },
            select,
          });
          if (!before) throw new NotFoundException('Booking extra not found');
          await this.assertConfiguration(transaction, {
            ...before,
            applicablePackageTypes: this.packageTypes(before),
            ...dto,
          });
          const { applicablePackageTypes, ...data } = dto;
          const after = await transaction.bookingExtra.update({
            where: { id },
            data: {
              ...data,
              ...(applicablePackageTypes
                ? {
                    applicablePackageTypes: {
                      deleteMany: {},
                      create: applicablePackageTypes.map((packageType) => ({
                        packageType,
                      })),
                    },
                  }
                : {}),
            },
            select,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'BOOKING_EXTRA_UPDATED',
              targetType: 'BOOKING_EXTRA',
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
        }),
      );
    } catch (error: unknown) {
      this.throwIfUniqueConflict(error);
      throw error;
    }
  }

  private async assertConfiguration(
    transaction: Prisma.TransactionClient,
    value: Configuration,
  ): Promise<void> {
    if (
      new Set(value.applicablePackageTypes).size !==
        value.applicablePackageTypes.length ||
      value.applicablePackageTypes.length === 0
    )
      throw new BadRequestException(
        'At least one unique package type is required',
      );
    if (
      (value.pricingMode === BookingExtraPricingMode.PER_QUANTITY) !==
      (value.maxQuantity !== null && value.maxQuantity !== undefined)
    )
      throw new BadRequestException(
        'Only per-quantity extras require a maximum quantity',
      );
    if (value.effect === BookingExtraEffect.EARLY_CHECK_IN) {
      if (!value.earlyCheckInTime)
        throw new BadRequestException('Early check-in extras require a time');
      if (
        value.applicablePackageTypes.length !== 1 ||
        value.applicablePackageTypes[0] !== PackageType.OVERNIGHT
      )
        throw new BadRequestException(
          'Early check-in applies only to overnight packages',
        );
      const settings = await transaction.resortSetting.findUniqueOrThrow({
        where: { id: 1 },
        select: { overnightCheckInTime: true, overnightCheckOutTime: true },
      });
      if (
        value.earlyCheckInTime >= settings.overnightCheckInTime ||
        value.earlyCheckInTime >= settings.overnightCheckOutTime
      ) {
        throw new BadRequestException(
          'Early check-in time must be before the standard overnight arrival and checkout times',
        );
      }
    } else if (value.earlyCheckInTime)
      throw new BadRequestException(
        'Only early check-in extras use an early check-in time',
      );
  }

  private async nextSlug(
    transaction: Prisma.TransactionClient,
    name: string,
  ): Promise<string> {
    const base = slugFromName(name);
    const existing = await transaction.bookingExtra.findMany({
      where: { slug: { startsWith: base } },
      select: { slug: true },
    });
    const taken = new Set(existing.map(({ slug }) => slug));
    if (!taken.has(base)) return base;

    for (let suffix = 2; ; suffix += 1) {
      const suffixText = `-${suffix}`;
      const candidate = `${base
        .slice(0, 160 - suffixText.length)
        .replace(/-+$/g, '')}${suffixText}`;
      if (!taken.has(candidate)) return candidate;
    }
  }

  private toResponse(record: Record): BookingExtraResponseDto {
    return {
      ...record,
      applicablePackageTypes: this.packageTypes(record),
      price: record.price.toFixed(2),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
  private packageTypes(record: Record): PackageType[] {
    return record.applicablePackageTypes.map(({ packageType }) => packageType);
  }
  private snapshot(record: Record): Prisma.InputJsonObject {
    return {
      name: record.name,
      slug: record.slug,
      description: record.description,
      status: record.status,
      applicablePackageTypes: this.packageTypes(record),
      pricingMode: record.pricingMode,
      price: record.price.toFixed(2),
      maxQuantity: record.maxQuantity,
      effect: record.effect,
      earlyCheckInTime: record.earlyCheckInTime,
    };
  }
  private throwIfUniqueConflict(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    )
      throw new ConflictException(
        'Booking extra name or slug is already in use',
      );
  }
}
