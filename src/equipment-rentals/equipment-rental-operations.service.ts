import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { AuditAction } from '../audit/audit.constants';
import { SettingsService } from '../settings/settings.service';
import { PaymentAccountsService } from '../settings/payment-accounts.service';
import { assertExternalReference } from '../common/payment-methods';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { EquipmentRentalsService } from './equipment-rentals.service';
import {
  AddEquipmentRentalChargeDto,
  ExtendEquipmentRentalDto,
  RecordEquipmentRentalPaymentDto,
  ReturnEquipmentRentalDto,
  VoidEquipmentRentalPaymentDto,
} from './dto/equipment-rentals.dto';
import { lockEquipmentTypes } from './rental-inventory';
import { rentalPaymentSummary } from './rental-summary';
import {
  calculateRentalPurchase,
  rentalRateSnapshotSchema,
} from './rental-rate';
const include = {
  assets: true,
  charges: true,
  payments: true,
  financialPayments: true,
} satisfies Prisma.EquipmentRentalInclude;
type Rental = Prisma.EquipmentRentalGetPayload<{ include: typeof include }>;
const maximumAmount = new Prisma.Decimal('9999999999.99');
@Injectable()
export class EquipmentRentalOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly rentals: EquipmentRentalsService,
    private readonly accounts: PaymentAccountsService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async returnRental(
    actor: AccessTokenPayload,
    id: string,
    dto: ReturnEquipmentRentalDto,
    context: SessionContext,
  ) {
    const assessment = {
      assetConditions: [...dto.assetConditions].sort((a, b) =>
        a.equipmentAssetId.localeCompare(b.equipmentAssetId),
      ),
      damagedQuantity: dto.damagedQuantity,
      note: dto.note ?? null,
    };
    return this.run(
      actor,
      id,
      dto.idempotencyKey,
      'return',
      assessment,
      async (tx, row, fingerprint) => {
        const prior = await tx.equipmentRental.findUnique({
          where: { returnIdempotencyKey: dto.idempotencyKey },
          select: { id: true, returnIdempotencyFingerprint: true },
        });
        if (prior) {
          this.same(
            prior.id,
            id,
            prior.returnIdempotencyFingerprint,
            fingerprint,
          );
          return;
        }
        if (row.status !== 'ISSUED' || row.returnedQuantity !== 0)
          throw new ConflictException(
            'Rental is already returned or requires partial-return reconciliation',
          );
        const now = new Date();
        if (now < row.issuedAt)
          throw new ConflictException(
            'Rental cannot be returned before it was issued',
          );
        await lockEquipmentTypes(tx, [row.equipmentTypeId]);
        const type = await tx.equipmentType.findUnique({
          where: { id: row.equipmentTypeId },
        });
        if (!type)
          throw new ConflictException('Rental equipment type is missing');
        let typeStatusAfter = type.status;
        if (row.trackingMode === 'INDIVIDUAL') {
          if (
            dto.damagedQuantity !== 0 ||
            row.assets.length !== row.quantity ||
            dto.assetConditions.length !== row.quantity ||
            dto.assetConditions.some(
              (asset) =>
                !row.assets.some(
                  (assigned) =>
                    assigned.equipmentAssetId === asset.equipmentAssetId,
                ),
            )
          )
            throw new BadRequestException(
              'Full return requires one condition for every assigned asset',
            );
          for (const asset of assessment.assetConditions)
            await tx.$queryRaw`SELECT id FROM equipment_assets WHERE id = ${asset.equipmentAssetId}::uuid FOR UPDATE`;
          const occupied = await tx.equipmentRentalAssetOccupancy.findMany({
            where: { rentalId: id },
            select: { equipmentAssetId: true },
          });
          if (
            occupied.length !== row.quantity ||
            row.assets.some(
              (asset) =>
                !occupied.some(
                  (owner) => owner.equipmentAssetId === asset.equipmentAssetId,
                ),
            )
          )
            throw new ConflictException(
              'Rental asset ownership requires reconciliation',
            );
          for (const asset of assessment.assetConditions)
            await tx.equipmentAsset.update({
              where: { id: asset.equipmentAssetId },
              data: {
                condition: asset.condition,
                status:
                  asset.condition === 'DAMAGED' ? 'MAINTENANCE' : 'AVAILABLE',
              },
            });
          await tx.equipmentRentalAssetOccupancy.deleteMany({
            where: { rentalId: id },
          });
          const usable = await tx.equipmentAsset.count({
            where: {
              equipmentTypeId: row.equipmentTypeId,
              status: 'AVAILABLE',
              condition: { not: 'DAMAGED' },
            },
          });
          if (usable === 0 && type.status === 'ACTIVE') {
            typeStatusAfter = 'INACTIVE';
            await tx.equipmentType.update({
              where: { id: type.id },
              data: { status: 'INACTIVE' },
            });
          }
        } else {
          if (dto.assetConditions.length || dto.damagedQuantity > row.quantity)
            throw new BadRequestException('Invalid quantity return assessment');
          const unavailable =
            (type.unavailableQuantity ?? 0) + dto.damagedQuantity;
          if (unavailable > (type.totalQuantity ?? 0))
            throw new ConflictException(
              'Returned damage count exceeds physical stock',
            );
          if (dto.damagedQuantity && (type.totalQuantity ?? 0) === unavailable)
            typeStatusAfter = 'INACTIVE';
          if (dto.damagedQuantity)
            await tx.equipmentType.update({
              where: { id: type.id },
              data: {
                unavailableQuantity: unavailable,
                ...((type.totalQuantity ?? 0) === unavailable
                  ? { status: 'INACTIVE' as const }
                  : {}),
              },
            });
        }
        await tx.equipmentRental.update({
          where: { id },
          data: {
            status: 'RETURNED',
            returnedQuantity: row.quantity,
            returnedAt: now,
            returnedByUserId: actor.sub,
            returnIdempotencyKey: dto.idempotencyKey,
            returnIdempotencyFingerprint: fingerprint,
            returnAssessment: assessment,
          },
        });
        await this.log(
          tx,
          actor,
          row,
          'equipment_rental.returned',
          {
            returnedAt: now.toISOString(),
            quantity: row.quantity,
            damagedQuantity:
              row.trackingMode === 'QUANTITY'
                ? dto.damagedQuantity
                : dto.assetConditions.filter(
                    (asset) => asset.condition === 'DAMAGED',
                  ).length,
            typeStatusBefore: type.status,
            typeStatusAfter,
          },
          context,
        );
      },
    );
  }

  async addCharge(
    actor: AccessTokenPayload,
    id: string,
    dto: AddEquipmentRentalChargeDto,
    context: SessionContext,
  ) {
    return this.run(
      actor,
      id,
      dto.idempotencyKey,
      'charge',
      { amount: dto.amount, reason: dto.reason },
      async (tx, row, fingerprint) => {
        const prior = await tx.equipmentRentalCharge.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
        });
        if (prior) {
          this.same(
            prior.rentalId,
            id,
            prior.idempotencyFingerprint,
            fingerprint,
          );
          return;
        }
        await this.activeStay(tx, row);
        this.amountCapacity(row, dto.amount);
        await tx.equipmentRentalCharge.create({
          data: {
            rentalId: id,
            kind: 'EXTRA',
            amount: dto.amount,
            reason: dto.reason,
            recordedByUserId: actor.sub,
            idempotencyKey: dto.idempotencyKey,
            idempotencyFingerprint: fingerprint,
          },
        });
        await this.log(
          tx,
          actor,
          row,
          'equipment_rental.charge_added',
          { amount: dto.amount },
          context,
        );
      },
    );
  }

  async recordPayment(
    actor: AccessTokenPayload,
    id: string,
    dto: RecordEquipmentRentalPaymentDto,
    context: SessionContext,
  ) {
    return this.run(
      actor,
      id,
      dto.idempotencyKey,
      'payment',
      {
        amount: dto.amount,
        method: dto.method,
        paymentAccountId: dto.paymentAccountId ?? null,
        externalReference: dto.externalReference ?? null,
      },
      async (tx, row, fingerprint) => {
        const prior = await tx.equipmentRentalPayment.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
        });
        if (prior) {
          this.same(
            prior.rentalId,
            id,
            prior.idempotencyFingerprint,
            fingerprint,
          );
          return;
        }
        await this.activeStay(tx, row);
        const due = rentalPaymentSummary(row).balanceDue;
        if (due === '0.00' || due !== dto.amount)
          throw new ConflictException(
            'Exact outstanding rental balance is required',
          );
        await this.createPayment(
          tx,
          actor,
          row,
          dto,
          dto.idempotencyKey,
          fingerprint,
          new Date(),
        );
        await this.log(
          tx,
          actor,
          row,
          'equipment_rental.payment_recorded',
          { amount: dto.amount },
          context,
        );
      },
    );
  }

  async voidPayment(
    actor: AccessTokenPayload,
    id: string,
    paymentId: string,
    dto: VoidEquipmentRentalPaymentDto,
    context: SessionContext,
  ) {
    return this.run(
      actor,
      id,
      dto.idempotencyKey,
      'void-payment',
      { paymentId, reason: dto.reason },
      async (tx, row, fingerprint) => {
        const prior = await tx.equipmentRentalPayment.findUnique({
          where: { voidIdempotencyKey: dto.idempotencyKey },
        });
        if (prior) {
          this.same(
            prior.rentalId,
            id,
            prior.voidIdempotencyFingerprint,
            fingerprint,
          );
          if (prior.id !== paymentId)
            throw new ConflictException(
              'Void request belongs to another payment',
            );
          return;
        }
        const payment = row.payments.find((item) => item.id === paymentId);
        if (!payment) throw new NotFoundException('Rental payment not found');
        if (payment.voidedAt)
          throw new ConflictException('Rental payment is already voided');
        const stay = await tx.reservation.findUnique({
          where: { id: row.reservationId },
          select: { status: true },
        });
        if (!stay || !['CHECKED_IN', 'CHECKED_OUT'].includes(stay.status))
          throw new ConflictException(
            'Rental corrections require an active or completed stay',
          );
        const now = new Date();
        await tx.equipmentRentalPayment.update({
          where: { id: paymentId },
          data: {
            voidedAt: now,
            voidedByUserId: actor.sub,
            voidReason: dto.reason,
            voidIdempotencyKey: dto.idempotencyKey,
            voidIdempotencyFingerprint: fingerprint,
          },
        });
        if (payment.ledgerPaymentId && tx.payment?.update) {
          await tx.payment.update({
            where: { id: payment.ledgerPaymentId },
            data: {
              voidedAt: now,
              voidedByUserId: actor.sub,
              voidReason: dto.reason,
            },
          });
        }
        await this.log(
          tx,
          actor,
          row,
          'equipment_rental.payment_voided',
          {
            paymentId,
            voidedAt: now.toISOString(),
            amount: payment.amount.toFixed(2),
          },
          context,
        );
      },
    );
  }

  async extend(
    actor: AccessTokenPayload,
    id: string,
    dto: ExtendEquipmentRentalDto,
    context: SessionContext,
  ) {
    return this.run(
      actor,
      id,
      dto.idempotencyKey,
      'extend',
      {
        blocks: dto.blocks,
        expectedDueAt: dto.expectedDueAt,
        expectedRate: dto.expectedRate,
        payment: {
          ...dto.payment,
          externalReference: dto.payment.externalReference ?? null,
        },
      },
      async (tx, row, fingerprint) => {
        const prior = await tx.equipmentRentalCharge.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
        });
        if (prior) {
          this.same(
            prior.rentalId,
            id,
            prior.idempotencyFingerprint,
            fingerprint,
          );
          return;
        }
        await this.activeStay(tx, row);
        if (row.status !== 'ISSUED' || row.returnedQuantity !== 0)
          throw new ConflictException(
            'Only a fully outstanding rental can be extended',
          );
        if (row.dueAt.toISOString() !== dto.expectedDueAt)
          throw new ConflictException(
            'Rental due time changed; refresh before paying',
          );
        if (rentalPaymentSummary(row).balanceDue !== '0.00')
          throw new ConflictException(
            'Settle outstanding rental charges before extending',
          );
        const initial = row.charges.find((charge) => charge.kind === 'INITIAL');
        const originalRate = rentalRateSnapshotSchema.parse(
          initial?.rateSnapshot,
        );
        if (!['PER_INTERVAL', 'PER_HOUR'].includes(originalRate.pricingMode))
          throw new ConflictException(
            'Daily and per-use rentals cannot be extended',
          );
        await lockEquipmentTypes(tx, [row.equipmentTypeId]);
        const type = await tx.equipmentType.findUnique({
          where: { id: row.equipmentTypeId },
        });
        if (
          !type ||
          type.status !== 'ACTIVE' ||
          !['PER_INTERVAL', 'PER_HOUR'].includes(type.pricingMode)
        )
          throw new ConflictException(
            'Equipment is not available for timed extension',
          );
        const interval =
          type.pricingMode === 'PER_HOUR' ? 60 : type.rentalIntervalMinutes;
        if (
          dto.expectedRate.price !== type.rentalPrice.toFixed(2) ||
          dto.expectedRate.pricingMode !== type.pricingMode ||
          dto.expectedRate.intervalMinutes !== interval
        )
          throw new ConflictException(
            'Equipment rate changed; refresh before paying',
          );
        await tx.$queryRaw`SELECT id FROM resort_settings WHERE id = 1 FOR SHARE`;
        const policy = await this.settings.get(tx),
          now = new Date();
        const local = new Date(now.getTime() + 8 * 3600000).toISOString();
        const opening =
          policy.rentalOpeningTime > row.openingTime
            ? policy.rentalOpeningTime
            : row.openingTime;
        const cutoff =
          policy.rentalCutoffTime < row.cutoffTime
            ? policy.rentalCutoffTime
            : row.cutoffTime;
        if (
          local.slice(0, 10) !== row.serviceDate.toISOString().slice(0, 10) ||
          local.slice(11, 16) < opening ||
          local.slice(11, 16) >= cutoff ||
          now >= row.dueAt
        )
          throw new ConflictException(
            'Rental extension window has ended or is not open',
          );
        if (row.trackingMode === 'INDIVIDUAL') {
          const occupied = await tx.equipmentRentalAssetOccupancy.findMany({
            where: { rentalId: id },
            select: { equipmentAssetId: true },
          });
          if (
            occupied.length !== row.quantity ||
            row.assets.some(
              (asset) =>
                !occupied.some(
                  (owner) => owner.equipmentAssetId === asset.equipmentAssetId,
                ),
            )
          )
            throw new ConflictException(
              'Rental ownership requires reconciliation',
            );
        }
        let rate: ReturnType<typeof calculateRentalPurchase>;
        try {
          rate = calculateRentalPurchase({
            issuedAt: row.dueAt,
            openingTime: opening,
            cutoffTime: cutoff,
            pricingMode: type.pricingMode,
            price: type.rentalPrice.toFixed(2),
            intervalMinutes:
              type.pricingMode === 'PER_INTERVAL'
                ? type.rentalIntervalMinutes
                : null,
            blocks: dto.blocks,
            quantity: row.quantity,
          });
        } catch (error) {
          if (error instanceof ZodError)
            throw new BadRequestException('Invalid extension duration or rate');
          if (error instanceof Error)
            throw new ConflictException(error.message);
          throw error;
        }
        if (dto.payment.amount !== rate.amount)
          throw new ConflictException(
            'Exact full extension payment is required',
          );
        this.amountCapacity(row, rate.amount);
        await tx.equipmentRentalCharge.create({
          data: {
            rentalId: id,
            kind: 'EXTENSION',
            amount: rate.amount,
            rateSnapshot: rate,
            recordedByUserId: actor.sub,
            idempotencyKey: dto.idempotencyKey,
            idempotencyFingerprint: fingerprint,
          },
        });
        await this.createPayment(
          tx,
          actor,
          row,
          dto.payment,
          randomUUID(),
          fingerprint,
          now,
        );
        await tx.equipmentRental.update({
          where: { id },
          data: { dueAt: new Date(rate.dueAt) },
        });
        await this.log(
          tx,
          actor,
          row,
          'equipment_rental.extended',
          {
            amount: rate.amount,
            beforeDueAt: row.dueAt.toISOString(),
            afterDueAt: rate.dueAt,
            blocks: dto.blocks,
          },
          context,
        );
      },
    );
  }

  private async run(
    actor: AccessTokenPayload,
    id: string,
    key: string,
    action: string,
    details: object,
    operation: (
      tx: Prisma.TransactionClient,
      row: Rental,
      fingerprint: string,
    ) => Promise<void>,
  ) {
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({ action, id, actorUserId: actor.sub, ...details }),
      )
      .digest('hex');
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`rental-operation:${key}`}, 0))::text AS lock`,
          );
          let row = await tx.equipmentRental.findUnique({
            where: { id },
            include,
          });
          if (!row) throw new NotFoundException('Equipment rental not found');
          await tx.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${row.reservationId}`}, 0))::text AS lock`,
          );
          await tx.$queryRaw`SELECT id FROM equipment_rentals WHERE id = ${id}::uuid FOR UPDATE`;
          row = await tx.equipmentRental.findUnique({ where: { id }, include });
          if (!row) throw new NotFoundException('Equipment rental not found');
          await operation(tx, row, fingerprint);
        },
        { timeout: 10000 },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException(
          'Rental request key is already used; retry the original operation',
        );
      throw error;
    }
    return this.rentals.findOne(id);
  }
  private same(
    priorId: string,
    id: string,
    priorFingerprint: string | null,
    fingerprint: string,
  ) {
    if (priorId !== id || priorFingerprint !== fingerprint)
      throw new ConflictException(
        'Idempotency key was used with different rental details',
      );
  }
  private async activeStay(tx: Prisma.TransactionClient, row: Rental) {
    const stay = await tx.reservation.findUnique({
      where: { id: row.reservationId },
      select: { status: true },
    });
    if (!stay || stay.status !== 'CHECKED_IN')
      throw new ConflictException(
        'Rental financial changes require a checked-in stay',
      );
  }
  private amountCapacity(row: Rental, amount: string) {
    if (
      new Prisma.Decimal(rentalPaymentSummary(row).chargedAmount)
        .add(amount)
        .gt(maximumAmount)
    )
      throw new ConflictException('Rental charges exceed supported amount');
  }
  private async createPayment(
    tx: Prisma.TransactionClient,
    actor: AccessTokenPayload,
    row: Rental,
    payment: {
      amount: string;
      method: 'CASH' | 'BANK_TRANSFER' | 'E_WALLET' | 'CARD' | 'OTHER';
      paymentAccountId?: string;
      externalReference?: string | null;
    },
    key: string,
    fingerprint: string,
    now: Date,
  ) {
    assertExternalReference(payment.method, payment.externalReference);
    const classification = await this.accounts.resolveForPayment(
      tx,
      payment.method,
      payment.paymentAccountId,
    );
    let ledgerPaymentId: string | null = null;
    const paymentDelegate = tx.payment as
      { create?: (args: unknown) => Promise<{ id: string }> } | undefined;
    if (paymentDelegate?.create) {
      const ledgerPayment = await paymentDelegate.create({
        data: {
          reference: `PAY-${randomUUID().replaceAll('-', '').slice(0, 24).toUpperCase()}`,
          reservationId: null,
          equipmentRentalId: row.id,
          amount: payment.amount,
          purpose: 'EQUIPMENT_RENTAL',
          method: payment.method,
          ...(classification.receivingAccountId ? classification : {}),
          externalReference: payment.externalReference ?? null,
          note: 'Equipment rental payment',
          receivedAt: now,
          recordedByUserId: actor.sub,
          idempotencyKey: key,
          idempotencyFingerprint: fingerprint,
        },
        select: { id: true },
      });
      ledgerPaymentId = ledgerPayment.id;
    }
    await tx.equipmentRentalPayment.create({
      data: {
        reference: `RPay-${randomUUID().replaceAll('-', '').slice(0, 24).toUpperCase()}`,
        ledgerPaymentId,
        rentalId: row.id,
        amount: payment.amount,
        method: payment.method,
        externalReference: payment.externalReference ?? null,
        receivedAt: now,
        recordedByUserId: actor.sub,
        idempotencyKey: key,
        idempotencyFingerprint: fingerprint,
      },
    });
  }
  private async log(
    tx: Prisma.TransactionClient,
    actor: AccessTokenPayload,
    row: Rental,
    action: AuditAction,
    details: Prisma.InputJsonObject,
    context: SessionContext,
  ) {
    await this.audit.record(
      {
        actorUserId: actor.sub,
        action,
        targetType: 'EQUIPMENT_RENTAL',
        targetId: row.id,
        details,
        context,
      },
      tx,
    );
    await this.notifications?.publish(tx, {
      action,
      targetType: 'EQUIPMENT_RENTAL',
      targetId: row.id,
    });
  }
}
