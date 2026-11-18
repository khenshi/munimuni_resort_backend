import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { VoucherRedemptionStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { VoucherRedemptionsService } from './voucher-redemptions.service';
import {
  CreateVoucherDto,
  ListVouchersQueryDto,
  normalizeVoucherCode,
  UpdateVoucherDto,
  VoucherListResponseDto,
  VoucherResponseDto,
  voucherDefinitionSchema,
} from './dto/vouchers.dto';

const include = {
  targets: { orderBy: { packageId: 'asc' as const } },
  redemptions: {
    where: {
      status: {
        in: [VoucherRedemptionStatus.HELD, VoucherRedemptionStatus.CONSUMED],
      },
    },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    select: { status: true, consumedAt: true },
  },
  _count: {
    select: {
      redemptions: {
        where: { status: VoucherRedemptionStatus.CONSUMED },
      },
    },
  },
} satisfies Prisma.VoucherInclude;
type VoucherRecord = Prisma.VoucherGetPayload<{ include: typeof include }>;
export type PricingVoucher = VoucherRecord;

@Injectable()
export class VouchersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redemptions: VoucherRedemptionsService,
  ) {}

  async list(query: ListVouchersQueryDto): Promise<VoucherListResponseDto> {
    const where: Prisma.VoucherWhereInput = {
      status: query.status,
      OR: query.search
        ? [
            { code: { contains: query.search, mode: 'insensitive' } },
            { name: { contains: query.search, mode: 'insensitive' } },
          ]
        : undefined,
    };
    const [records, total] = await this.prisma.$transaction(async (tx) => {
      await this.redemptions.releaseExpiredCheckoutHolds(tx);
      return Promise.all([
        tx.voucher.findMany({
          where,
          include,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        tx.voucher.count({ where }),
      ]);
    });
    return {
      data: records.map((record) => this.response(record)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findOne(id: string): Promise<VoucherResponseDto> {
    const record = await this.prisma.$transaction(async (tx) => {
      await this.redemptions.releaseExpiredCheckoutHolds(tx);
      return tx.voucher.findUnique({
        where: { id },
        include,
      });
    });
    if (!record) throw new NotFoundException('Voucher not found');
    return this.response(record);
  }

  create(
    actor: AccessTokenPayload,
    dto: CreateVoucherDto,
    context: SessionContext,
  ) {
    return this.mutate(actor, undefined, dto, context);
  }

  update(
    actor: AccessTokenPayload,
    id: string,
    dto: UpdateVoucherDto,
    context: SessionContext,
  ) {
    return this.mutate(actor, id, dto, context);
  }

  async resolveForPricing(
    tx: Prisma.TransactionClient,
    code: string,
    packageId: string,
    packageType: 'DAY_TOUR' | 'OVERNIGHT',
    now = new Date(),
  ): Promise<PricingVoucher> {
    const normalized = normalizeVoucherCode(code);
    const voucher = await tx.voucher.findUnique({
      where: { code: normalized },
      include,
    });
    if (!voucher || voucher.status !== 'ACTIVE')
      throw new BadRequestException('Voucher code is invalid or inactive');
    if (
      (voucher.startsAt && voucher.startsAt > now) ||
      (voucher.endsAt && voucher.endsAt <= now)
    )
      throw new BadRequestException('Voucher code is outside its valid window');
    if (voucher.packageType && voucher.packageType !== packageType)
      throw new BadRequestException('Voucher is not valid for this package');
    if (
      voucher.targets.length > 0 &&
      !voucher.targets.some((target) => target.packageId === packageId)
    )
      throw new BadRequestException('Voucher is not valid for this package');
    return voucher;
  }

  pricingSnapshot(voucher: PricingVoucher) {
    return {
      id: voucher.id,
      code: voucher.code,
      name: voucher.name,
      discountType: voucher.discountType,
      value: voucher.value.toFixed(2),
      applicationBasis: voucher.applicationBasis,
      chargeScope: voucher.chargeScope,
      packageType: voucher.packageType,
      packageIds: voucher.targets.map((target) => target.packageId).sort(),
      startsAt: voucher.startsAt?.toISOString() ?? null,
      endsAt: voucher.endsAt?.toISOString() ?? null,
    };
  }

  private async mutate(
    actor: AccessTokenPayload,
    id: string | undefined,
    dto: CreateVoucherDto | UpdateVoucherDto,
    context: SessionContext,
  ): Promise<VoucherResponseDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (id)
          await tx.$queryRaw`SELECT id FROM vouchers WHERE id = ${id}::uuid FOR UPDATE`;
        const before = id
          ? await tx.voucher.findUnique({ where: { id }, include })
          : null;
        if (id && !before) throw new NotFoundException('Voucher not found');
        const parsed = voucherDefinitionSchema.safeParse({
          ...(before ? this.response(before) : {}),
          ...dto,
        });
        if (!parsed.success)
          throw new BadRequestException(
            parsed.error.issues.map((issue) => issue.message),
          );
        const value = parsed.data;
        const reason = 'reason' in dto ? dto.reason?.trim() || null : null;
        const packages = value.packageIds.length
          ? await tx.package.findMany({
              where: { id: { in: value.packageIds } },
              select: { id: true, type: true },
            })
          : [];
        if (packages.length !== value.packageIds.length)
          throw new BadRequestException('Every target package must exist');
        if (
          value.packageType &&
          packages.some((pkg) => pkg.type !== value.packageType)
        )
          throw new BadRequestException(
            'Target packages must match the selected package type',
          );
        const data = {
          name: value.name,
          status: value.status,
          discountType: value.discountType,
          value: value.value,
          maxRedemptions: value.maxRedemptions,
          applicationBasis: value.applicationBasis,
          chargeScope: value.chargeScope,
          packageType: value.packageType,
          startsAt: value.startsAt ? new Date(value.startsAt) : null,
          endsAt: value.endsAt ? new Date(value.endsAt) : null,
        };
        const targets = value.packageIds.map((packageId) => ({ packageId }));
        const after = before
          ? await tx.voucher.update({
              where: { id: before.id },
              data: {
                ...data,
                targets: { deleteMany: {}, create: targets },
              },
              include,
            })
          : await tx.voucher.create({
              data: {
                ...data,
                code: value.code,
                targets: { create: targets },
              },
              include,
            });
        const response = this.response(after);
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: !before
              ? 'VOUCHER_CREATED'
              : before.status !== after.status
                ? after.status === 'ACTIVE'
                  ? 'VOUCHER_REACTIVATED'
                  : 'VOUCHER_DEACTIVATED'
                : 'VOUCHER_UPDATED',
            targetType: 'VOUCHER',
            targetId: after.id,
            details: {
              before: before ? { ...this.response(before) } : null,
              after: { ...response },
              reason,
            },
            context,
          },
          tx,
        );
        return response;
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException('Voucher code already exists');
      throw error;
    }
  }

  private response(record: VoucherRecord): VoucherResponseDto {
    const redemption = record.redemptions?.[0];
    return {
      id: record.id,
      code: record.code,
      name: record.name,
      status: record.status,
      maxRedemptions: record.maxRedemptions,
      redemptionStatus:
        record.maxRedemptions !== null &&
        record._count.redemptions >= record.maxRedemptions
          ? 'CONSUMED'
          : redemption?.status === 'HELD'
            ? 'HELD'
            : 'AVAILABLE',
      redeemedAt: redemption?.consumedAt?.toISOString() ?? null,
      redemptionsUsed: record._count.redemptions,
      discountType: record.discountType,
      value: record.value.toFixed(2),
      applicationBasis: record.applicationBasis,
      chargeScope: record.chargeScope,
      packageType: record.packageType,
      packageIds: record.targets.map((target) => target.packageId).sort(),
      startsAt: record.startsAt?.toISOString() ?? null,
      endsAt: record.endsAt?.toISOString() ?? null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
