import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { z, ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { PaymentAccountsService } from '../settings/payment-accounts.service';
import { receivingAccountSnapshotSchema } from '../settings/dto/payment-accounts.dto';
import { assertExternalReference } from '../common/payment-methods';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import {
  ListEquipmentRentalsQueryDto,
  EquipmentRentalListResponseDto,
  ReturnEquipmentRentalDto,
  IssueEquipmentRentalDto,
  EquipmentRentalResponseDto,
  EquipmentRentalAvailabilityDto,
} from './dto/equipment-rentals.dto';
import {
  calculateRentalPurchase,
  rentalRateSnapshotSchema,
} from './rental-rate';
import {
  freeRentalAssetWhere,
  lockEquipmentTypes,
  outstandingRentalQuantity,
} from './rental-inventory';
import { rentalPaymentSummary } from './rental-summary';
const rentalInclude = {
  assets: true,
  charges: { orderBy: { createdAt: 'asc' as const } },
  payments: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      ledgerPayment: {
        select: {
          receivingAccountId: true,
          receivingAccountSnapshot: true,
        },
      },
    },
  },
} satisfies Prisma.EquipmentRentalInclude;
type RentalRecord = Prisma.EquipmentRentalGetPayload<{
  include: typeof rentalInclude;
}>;
const reference = (prefix: string) =>
  `${prefix}-${randomUUID().replaceAll('-', '').slice(0, 24).toUpperCase()}`;
@Injectable()
export class EquipmentRentalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly accounts: PaymentAccountsService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}
  async availability(id: string): Promise<EquipmentRentalAvailabilityDto> {
    return this.prisma.$transaction(async (tx) => {
      const type = await tx.equipmentType.findUnique({
        where: { id },
      });
      if (!type) throw new NotFoundException('Equipment type not found');
      const policy = await this.settings.get(tx),
        now = new Date();
      const clock = new Date(now.getTime() + 8 * 3600000)
        .toISOString()
        .slice(11, 16);
      const rentable = type.status === 'ACTIVE';
      const available =
        type.trackingMode === 'INDIVIDUAL'
          ? await tx.equipmentAsset.count({ where: freeRentalAssetWhere(id) })
          : (type.totalQuantity ?? 0) -
            (type.unavailableQuantity ?? 0) -
            (await outstandingRentalQuantity(tx, id));
      return {
        equipmentTypeId: id,
        evaluatedAt: now.toISOString(),
        timezone: 'Asia/Manila',
        openingTime: policy.rentalOpeningTime,
        cutoffTime: policy.rentalCutoffTime,
        withinOperatingHours:
          clock >= policy.rentalOpeningTime && clock < policy.rentalCutoffTime,
        rentable,
        trackingMode: type.trackingMode,
        availableQuantity: rentable ? Math.max(available, 0) : 0,
        rate: rentable
          ? {
              price: type.rentalPrice.toFixed(2),
              pricingMode: type.pricingMode,
              intervalMinutes:
                type.pricingMode === 'PER_HOUR'
                  ? 60
                  : type.rentalIntervalMinutes,
            }
          : null,
      };
    });
  }
  async findAll(
    query: ListEquipmentRentalsQueryDto,
  ): Promise<EquipmentRentalListResponseDto> {
    const now = new Date();
    const where: Prisma.EquipmentRentalWhereInput = {
      status: query.overdue === undefined ? query.status : 'ISSUED',
      reservationId: query.reservationId,
      equipmentTypeId: query.equipmentTypeId,
      ...(query.overdue === undefined
        ? {}
        : { dueAt: query.overdue ? { lte: now } : { gt: now } }),
      ...(query.from || query.to
        ? {
            serviceDate: {
              ...(query.from
                ? { gte: new Date(`${query.from}T00:00:00Z`) }
                : {}),
              ...(query.to ? { lte: new Date(`${query.to}T00:00:00Z`) } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { reference: { contains: query.search, mode: 'insensitive' } },
              {
                equipmentTypeName: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };
    return this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.equipmentRental.findMany({
          where,
          include: rentalInclude,
          orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        });
        const total = await tx.equipmentRental.count({ where });
        return {
          data: rows.map((row) => this.toResponse(row)),
          pagination: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: Math.ceil(total / query.limit),
          },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async findOne(id: string): Promise<EquipmentRentalResponseDto> {
    const row = await this.prisma.equipmentRental.findUnique({
      where: { id },
      include: rentalInclude,
    });
    if (!row) throw new NotFoundException('Equipment rental not found');
    return this.toResponse(row);
  }
  async issue(
    actor: AccessTokenPayload,
    dto: IssueEquipmentRentalDto,
    context: SessionContext,
  ): Promise<EquipmentRentalResponseDto> {
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          ...dto,
          equipmentAssetIds: [...dto.equipmentAssetIds].sort(),
          actorUserId: actor.sub,
        }),
      )
      .digest('hex');
    try {
      const row = await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`rental-issue:${dto.idempotencyKey}`}, 0))::text AS lock`,
          );
          const prior = await tx.equipmentRental.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            include: rentalInclude,
          });
          if (prior) {
            if (prior.idempotencyFingerprint !== fingerprint)
              throw new ConflictException(
                'Idempotency key was used with different rental details',
              );
            return prior;
          }
          await tx.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${dto.reservationId}`}, 0))::text AS lock`,
          );
          const stay = await tx.reservation.findUnique({
            where: { id: dto.reservationId },
            select: { status: true },
          });
          if (!stay) throw new NotFoundException('Reservation not found');
          if (stay.status !== 'CHECKED_IN')
            throw new ConflictException(
              'Only checked-in guests may rent equipment',
            );
          await lockEquipmentTypes(tx, [dto.equipmentTypeId]);
          const type = await tx.equipmentType.findUnique({
            where: { id: dto.equipmentTypeId },
          });
          if (!type) throw new NotFoundException('Equipment type not found');
          if (type.status !== 'ACTIVE')
            throw new ConflictException(
              'Equipment is not available for rental',
            );
          const actualInterval =
            type.pricingMode === 'PER_HOUR' ? 60 : type.rentalIntervalMinutes;
          if (
            dto.expectedRate.pricingMode !== type.pricingMode ||
            dto.expectedRate.price !== type.rentalPrice.toFixed(2) ||
            dto.expectedRate.intervalMinutes !== actualInterval
          )
            throw new ConflictException(
              'Equipment rate changed; refresh the rate before payment',
            );
          await tx.$queryRaw`SELECT id FROM resort_settings WHERE id = 1 FOR SHARE`;
          const policy = await this.settings.get(tx);
          let ids: string[] = [];
          if (type.trackingMode === 'INDIVIDUAL') {
            if (
              dto.equipmentAssetIds.length &&
              dto.equipmentAssetIds.length !== dto.quantity
            )
              throw new BadRequestException(
                'Asset count must match rental quantity',
              );
            const assets = await tx.equipmentAsset.findMany({
              where: {
                ...freeRentalAssetWhere(type.id),
                ...(dto.equipmentAssetIds.length
                  ? { id: { in: dto.equipmentAssetIds } }
                  : {}),
              },
              orderBy: [{ code: 'asc' }, { id: 'asc' }],
              take: dto.quantity,
              select: { id: true },
            });
            if (assets.length !== dto.quantity)
              throw new ConflictException(
                'Requested equipment assets are unavailable',
              );
            ids = assets.map((asset) => asset.id);
            for (const id of [...ids].sort())
              await tx.$queryRaw`SELECT id FROM equipment_assets WHERE id = ${id}::uuid FOR UPDATE`;
          } else {
            if (dto.equipmentAssetIds.length)
              throw new BadRequestException(
                'Quantity-tracked rentals cannot select assets',
              );
            const available =
              (type.totalQuantity ?? 0) -
              (type.unavailableQuantity ?? 0) -
              (await outstandingRentalQuantity(tx, type.id));
            if (dto.quantity > available)
              throw new ConflictException('Insufficient equipment quantity');
          }
          const now = new Date();
          let rate: ReturnType<typeof calculateRentalPurchase>;
          try {
            rate = calculateRentalPurchase({
              issuedAt: now,
              openingTime: policy.rentalOpeningTime,
              cutoffTime: policy.rentalCutoffTime,
              pricingMode: type.pricingMode,
              price: type.rentalPrice.toFixed(2),
              intervalMinutes:
                type.pricingMode === 'PER_INTERVAL'
                  ? type.rentalIntervalMinutes
                  : null,
              blocks: dto.blocks,
              quantity: dto.quantity,
            });
          } catch (error) {
            if (error instanceof ZodError)
              throw new BadRequestException(
                'Invalid rental duration or catalog rate',
              );
            if (error instanceof Error)
              throw new ConflictException(error.message);
            throw error;
          }
          if (dto.payment.amount !== rate.amount)
            throw new ConflictException(
              'Exact full rental payment is required',
            );
          assertExternalReference(
            dto.payment.method,
            dto.payment.externalReference,
          );
          const classification = await this.accounts.resolveForPayment(
            tx,
            dto.payment.method,
            dto.payment.paymentAccountId,
          );
          const rental = await tx.equipmentRental.create({
            data: {
              reference: reference('RENT'),
              reservationId: dto.reservationId,
              equipmentTypeId: type.id,
              equipmentTypeName: type.name,
              trackingMode: type.trackingMode,
              quantity: dto.quantity,
              serviceDate: new Date(`${rate.serviceDate}T00:00:00Z`),
              openingTime: rate.openingTime,
              cutoffTime: rate.cutoffTime,
              issuedAt: now,
              dueAt: new Date(rate.dueAt),
              issuedByUserId: actor.sub,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: fingerprint,
              assets: {
                create: ids.map((equipmentAssetId) => ({
                  equipmentAssetId,
                })),
              },
              charges: {
                create: {
                  kind: 'INITIAL',
                  amount: rate.amount,
                  rateSnapshot: rate,
                  recordedByUserId: actor.sub,
                  idempotencyKey: randomUUID(),
                  idempotencyFingerprint: fingerprint,
                },
              },
            },
            include: rentalInclude,
          });
          const ledgerPayment = await tx.payment.create({
            data: {
              reference: reference('PAY'),
              reservationId: null,
              equipmentRentalId: rental.id,
              amount: dto.payment.amount,
              purpose: 'EQUIPMENT_RENTAL',
              method: dto.payment.method,
              ...(classification.receivingAccountId ? classification : {}),
              externalReference: dto.payment.externalReference ?? null,
              note: 'Equipment rental payment',
              receivedAt: now,
              recordedByUserId: actor.sub,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: fingerprint,
            },
            select: { id: true },
          });
          await tx.equipmentRentalPayment.create({
            data: {
              reference: reference('RPay'),
              ledgerPaymentId: ledgerPayment.id,
              rentalId: rental.id,
              amount: dto.payment.amount,
              method: dto.payment.method,
              externalReference: dto.payment.externalReference ?? null,
              receivedAt: now,
              recordedByUserId: actor.sub,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: fingerprint,
            },
          });
          const rentalWithPayment = await tx.equipmentRental.findUnique({
            where: { id: rental.id },
            include: rentalInclude,
          });
          if (!rentalWithPayment)
            throw new ConflictException('Issued rental could not be reloaded');
          if (ids.length)
            await tx.equipmentRentalAssetOccupancy.createMany({
              data: ids.map((equipmentAssetId) => ({
                equipmentAssetId,
                rentalId: rental.id,
                occupiedAt: now,
              })),
            });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'equipment_rental.issued',
              targetType: 'EQUIPMENT_RENTAL',
              targetId: rental.id,
              details: {
                reservationId: dto.reservationId,
                equipmentTypeId: type.id,
                quantity: dto.quantity,
                amount: rate.amount,
                issuedAt: now.toISOString(),
                dueAt: rate.dueAt,
              },
              context,
            },
            tx,
          );
          await this.notifications?.publish(tx, {
            action: 'equipment_rental.issued',
            targetType: 'EQUIPMENT_RENTAL',
            targetId: rental.id,
          });
          return rentalWithPayment;
        },
        { timeout: 10000 },
      );
      return this.toResponse(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException(
          'Rental identity or equipment ownership conflict; retry with the same idempotency key',
        );
      throw error;
    }
  }
  private toResponse(row: RentalRecord): EquipmentRentalResponseDto {
    return {
      id: row.id,
      reference: row.reference,
      reservationId: row.reservationId,
      equipmentTypeId: row.equipmentTypeId,
      equipmentTypeName: row.equipmentTypeName,
      trackingMode: row.trackingMode,
      quantity: row.quantity,
      returnedQuantity: row.returnedQuantity,
      status: row.status,
      serviceDate: row.serviceDate.toISOString().slice(0, 10),
      openingTime: row.openingTime,
      cutoffTime: row.cutoffTime,
      timezone: 'Asia/Manila',
      issuedAt: row.issuedAt.toISOString(),
      dueAt: row.dueAt.toISOString(),
      returnedAt: row.returnedAt?.toISOString() ?? null,
      issuedByUserId: row.issuedByUserId,
      returnedByUserId: row.returnedByUserId,
      returnAssessment:
        row.returnAssessment === null
          ? null
          : ReturnEquipmentRentalDto.schema
              .omit({ idempotencyKey: true })
              .extend({ note: z.string().nullable() })
              .parse(row.returnAssessment),
      equipmentAssetIds: row.assets.map((asset) => asset.equipmentAssetId),
      charges: row.charges.map((charge) => ({
        id: charge.id,
        kind: charge.kind,
        amount: charge.amount.toFixed(2),
        reason: charge.reason,
        rateSnapshot:
          charge.rateSnapshot === null
            ? null
            : rentalRateSnapshotSchema.parse(charge.rateSnapshot),
      })),
      payments: row.payments.map((payment) => ({
        id: payment.id,
        reference: payment.reference,
        amount: payment.amount.toFixed(2),
        method: payment.method,
        receivingAccountId: payment.ledgerPayment?.receivingAccountId ?? null,
        receivingAccountSnapshot: payment.ledgerPayment
          ?.receivingAccountSnapshot
          ? receivingAccountSnapshotSchema.parse(
              payment.ledgerPayment.receivingAccountSnapshot,
            )
          : null,
        externalReference: payment.externalReference,
        receivedAt: payment.receivedAt.toISOString(),
        voidedAt: payment.voidedAt?.toISOString() ?? null,
        voidedByUserId: payment.voidedByUserId,
        voidReason: payment.voidReason,
      })),
      paymentSummary: rentalPaymentSummary(row),
    };
  }
}
