import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  bookingPaymentSnapshotSchema,
  snapshotStayTimes,
} from '../reservations/booking-payment-snapshot';
import { ReservationsService } from '../reservations/reservations.service';
import { toStaySchedule } from '../reservations/stay-schedule';
import {
  CancelCheckoutHoldDto,
  CheckoutHoldResponseDto,
  StaffCheckoutHoldResponseDto,
  StartCheckoutHoldDto,
} from './dto/checkout-holds.dto';

const holdSelect = {
  id: true,
  reference: true,
  status: true,
  bookingSnapshot: true,
  totalAmount: true,
  paymentOption: true,
  downpaymentPercentage: true,
  requiredInitialAmount: true,
  expiresAt: true,
  idempotencyFingerprint: true,
} satisfies Prisma.CheckoutHoldSelect;
type HoldRecord = Prisma.CheckoutHoldGetPayload<{ select: typeof holdSelect }>;

@Injectable()
export class CheckoutHoldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reservations: ReservationsService,
    private readonly audit: AuditService,
    @Optional()
    @InjectPinoLogger(CheckoutHoldsService.name)
    private readonly logger?: PinoLogger,
  ) {}

  async start(
    dto: StartCheckoutHoldDto,
    context: SessionContext,
  ): Promise<CheckoutHoldResponseDto> {
    const record = await this.startInternal(dto, context, {
      referencePrefix: 'HOLD-',
      fingerprintScope: 'PUBLIC',
      voucherAudience: 'PUBLIC',
    });
    return this.toResponse(record);
  }

  async startStaff(
    actor: AccessTokenPayload,
    dto: StartCheckoutHoldDto,
    context: SessionContext,
  ): Promise<StaffCheckoutHoldResponseDto> {
    const record = await this.startInternal(dto, context, {
      referencePrefix: 'STAFF-HOLD-',
      fingerprintScope: `STAFF:${actor.sub}`,
      voucherAudience: 'STAFF',
    });
    return this.toStaffResponse(record);
  }

  async findStaff(reference: string): Promise<StaffCheckoutHoldResponseDto> {
    const record = await this.findRecord(reference);
    if (!record.reference.startsWith('STAFF-HOLD-'))
      throw new NotFoundException('Staff checkout hold not found');
    return this.toStaffResponse(record);
  }

  private async startInternal(
    dto: StartCheckoutHoldDto,
    context: SessionContext,
    options: {
      referencePrefix: 'HOLD-' | 'STAFF-HOLD-';
      fingerprintScope: string;
      voucherAudience: 'PUBLIC' | 'STAFF';
    },
  ): Promise<HoldRecord> {
    const staffTiming = options.referencePrefix === 'STAFF-HOLD-';
    const startedAt = performance.now();
    const fingerprint = this.fingerprint(dto, options.fingerprintScope);
    let existing = await this.prisma.checkoutHold.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      select: holdSelect,
    });
    if (existing) {
      if (existing.status === 'ACTIVE' && existing.expiresAt <= new Date()) {
        const existingId = existing.id;
        existing = await this.prisma.$transaction(async (transaction) => {
          await this.reservations.expireStaleCheckoutHolds(transaction);
          return transaction.checkoutHold.findUniqueOrThrow({
            where: { id: existingId },
            select: holdSelect,
          });
        });
      }
      this.assertFingerprint(existing.idempotencyFingerprint, fingerprint);
      this.assertReferencePrefix(existing.reference, options.referencePrefix);
      if (staffTiming)
        this.logger?.info(
          {
            event: 'staff_checkout_hold_timing',
            outcome: 'reused',
            totalMs: Math.round(performance.now() - startedAt),
          },
          'Staff checkout hold timing',
        );
      return existing;
    }

    const lookupDoneAt = performance.now();
    const stages: Record<string, number> = {};
    const id = randomUUID();
    const record = await this.prisma.$transaction(
      async (transaction) => {
        const transactionStartedAt = performance.now();
        stages.transactionWaitMs = transactionStartedAt - lookupDoneAt;
        await transaction.$queryRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout-hold-key:${dto.idempotencyKey}`}, 0))::text AS lock`,
        );
        const lockedAt = performance.now();
        stages.keyLockMs = lockedAt - transactionStartedAt;
        const concurrent = await transaction.checkoutHold.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          select: holdSelect,
        });
        if (concurrent) {
          this.assertFingerprint(
            concurrent.idempotencyFingerprint,
            fingerprint,
          );
          this.assertReferencePrefix(
            concurrent.reference,
            options.referencePrefix,
          );
          stages.concurrentLookupMs = performance.now() - lockedAt;
          return concurrent;
        }

        const preparedStartedAt = performance.now();
        stages.concurrentLookupMs = preparedStartedAt - lockedAt;
        const { snapshot, available, checkoutHoldMinutes } =
          await this.reservations.preparePaymentRequest(
            transaction,
            dto,
            undefined,
            {
              deferAccommodationAvailability: true,
              voucherAudience: options.voucherAudience,
            },
          );
        stages.bookingPreparationMs = performance.now() - preparedStartedAt;
        if (!available)
          throw new ConflictException(
            'The selected package is no longer available for these dates',
          );
        const selectionStartedAt = performance.now();
        const unitIds = await this.reservations.selectUnitsForSnapshot(
          transaction,
          snapshot,
        );
        stages.unitSelectionMs = performance.now() - selectionStartedAt;
        if (unitIds === null)
          throw new ConflictException(
            'The selected accommodation units are no longer available',
          );
        const totalAmount = new Prisma.Decimal(snapshot.pricing.totalAmount);
        const paymentOption = dto.paymentOption ?? 'FULL';
        const downpaymentPercentage =
          snapshot.policy.downpaymentPercentage ?? 50;
        const requiredInitialAmount =
          paymentOption === 'FULL'
            ? totalAmount
            : totalAmount
                .mul(downpaymentPercentage)
                .div(100)
                .toDecimalPlaces(2);
        const expiresAt = new Date(Date.now() + checkoutHoldMinutes * 60_000);
        const persistenceStartedAt = performance.now();
        const record = await transaction.checkoutHold.create({
          data: {
            id,
            reference: `${options.referencePrefix}${randomBytes(8).toString('hex').toUpperCase()}`,
            status: 'ACTIVE',
            packageId: snapshot.package.id,
            packageType: snapshot.package.type,
            startDate: new Date(`${snapshot.stay.startDate}T00:00:00.000Z`),
            endDate: new Date(`${snapshot.stay.endDate}T00:00:00.000Z`),
            guestCount: snapshot.stay.guestCount,
            contactEmail: snapshot.contact.email ?? '',
            bookingSnapshot: snapshot,
            totalAmount,
            paymentOption,
            downpaymentPercentage,
            requiredInitialAmount,
            expiresAt,
            idempotencyKey: dto.idempotencyKey,
            idempotencyFingerprint: fingerprint,
            unitHolds: {
              create: unitIds.map((accommodationUnitId) => ({
                accommodationUnitId,
                startDate: new Date(`${snapshot.stay.startDate}T00:00:00.000Z`),
                endDate: new Date(`${snapshot.stay.endDate}T00:00:00.000Z`),
                blocksAvailability: true,
              })),
            },
          },
          select: holdSelect,
        });
        await this.reservations.reserveVoucherForHold(
          transaction,
          snapshot,
          record.id,
          options.voucherAudience,
        );
        await this.audit.record(
          {
            action: 'checkout_hold.created',
            targetType: 'CHECKOUT_HOLD',
            targetId: record.id,
            details: {
              reference: record.reference,
              expiresAt: record.expiresAt.toISOString(),
            },
            context,
          },
          transaction,
        );
        stages.persistenceMs = performance.now() - persistenceStartedAt;
        stages.transactionWorkDoneAt = performance.now();
        return record;
      },
      { timeout: 10_000 },
    );
    if (staffTiming) {
      const finishedAt = performance.now();
      const { transactionWorkDoneAt, ...durations } = stages;
      this.logger?.info(
        {
          event: 'staff_checkout_hold_timing',
          outcome: stages.persistenceMs === undefined ? 'reused' : 'created',
          totalMs: Math.round(finishedAt - startedAt),
          idempotencyLookupMs: Math.round(lookupDoneAt - startedAt),
          ...Object.fromEntries(
            Object.entries(durations).map(([key, value]) => [
              key,
              Math.round(value),
            ]),
          ),
          commitMs: transactionWorkDoneAt
            ? Math.round(finishedAt - transactionWorkDoneAt)
            : undefined,
        },
        'Staff checkout hold timing',
      );
    }
    return record;
  }

  async findOne(reference: string): Promise<CheckoutHoldResponseDto> {
    const record = await this.findRecord(reference);
    if (!record.reference.startsWith('HOLD-'))
      throw new NotFoundException('Checkout hold not found');
    return this.toResponse(record);
  }

  async cancel(
    reference: string,
    dto: CancelCheckoutHoldDto,
    context: SessionContext,
  ): Promise<CheckoutHoldResponseDto> {
    if (!reference.startsWith('HOLD-'))
      throw new NotFoundException('Checkout hold not found');
    const record = await this.prisma.$transaction(async (transaction) => {
      const where = { reference, idempotencyKey: dto.idempotencyKey };
      const initial = await transaction.checkoutHold.findUnique({
        where,
        select: { id: true },
      });
      if (!initial) throw new NotFoundException('Checkout hold not found');
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout-hold:${initial.id}`}, 0))::text AS lock`,
      );
      const hold = await transaction.checkoutHold.findUniqueOrThrow({
        where,
        select: holdSelect,
      });
      if (hold.status === 'CONVERTED')
        throw new ConflictException('Checkout hold has already been submitted');
      if (hold.status === 'EXPIRED') return hold;
      const assignments = await transaction.reservationUnitAssignment.findMany({
        where: { checkoutHoldId: hold.id, blocksAvailability: true },
        select: { accommodationUnitId: true },
        orderBy: { accommodationUnitId: 'asc' },
      });
      for (const assignment of assignments)
        await transaction.$queryRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${assignment.accommodationUnitId}`}, 0))::text AS lock`,
        );
      const now = new Date();
      await transaction.reservationUnitAssignment.updateMany({
        where: { checkoutHoldId: hold.id, blocksAvailability: true },
        data: { blocksAvailability: false },
      });
      const expired = await transaction.checkoutHold.update({
        where: { id: hold.id },
        data: {
          status: 'EXPIRED',
          expiresAt: hold.expiresAt < now ? hold.expiresAt : now,
          expiredAt: now,
        },
        select: holdSelect,
      });
      await this.reservations.releaseVoucherForCheckoutHold(
        transaction,
        hold.id,
        'Checkout hold cancelled',
      );
      await this.audit.record(
        {
          action: 'checkout_hold.cancelled',
          targetType: 'CHECKOUT_HOLD',
          targetId: hold.id,
          details: { reference: hold.reference },
          context,
        },
        transaction,
      );
      return expired;
    });
    return this.toResponse(record);
  }

  private async findRecord(reference: string): Promise<HoldRecord> {
    const record = await this.prisma.$transaction(async (transaction) => {
      await this.reservations.expireStaleCheckoutHolds(transaction);
      return transaction.checkoutHold.findUnique({
        where: { reference },
        select: holdSelect,
      });
    });
    if (!record) throw new NotFoundException('Checkout hold not found');
    return record;
  }

  toResponse(record: HoldRecord): CheckoutHoldResponseDto {
    return this.mapResponse(record);
  }

  toStaffResponse(record: HoldRecord): StaffCheckoutHoldResponseDto {
    return this.mapResponse(record);
  }

  private mapResponse(record: HoldRecord) {
    const snapshot = bookingPaymentSnapshotSchema.parse(record.bookingSnapshot);
    return {
      reference: record.reference,
      status: record.status,
      expiresAt: record.expiresAt.toISOString(),
      totalAmount: record.totalAmount.toFixed(2),
      paymentOption: record.paymentOption,
      downpaymentPercentage: record.downpaymentPercentage,
      requiredInitialAmount: record.requiredInitialAmount.toFixed(2),
      inventoryHeld:
        record.status === 'ACTIVE' && record.expiresAt.getTime() > Date.now(),
      booking: {
        package: snapshot.package,
        stay: snapshot.stay,
        contact: snapshot.contact,
        specialRequests: snapshot.specialRequests,
        extras: snapshot.extras,
        pricing: snapshot.pricing,
        schedule: toStaySchedule(
          snapshot.package.type,
          snapshot.stay.startDate,
          snapshot.stay.endDate,
          snapshotStayTimes(snapshot),
        ),
      },
    };
  }

  private fingerprint(dto: StartCheckoutHoldDto, scope: string): string {
    const values = [
      dto.packageId,
      dto.startDate,
      dto.endDate ?? null,
      dto.guestCount,
      dto.firstName,
      dto.lastName,
      dto.email,
      dto.phone,
      dto.specialRequests ?? null,
      dto.selectedExtras,
      dto.voucherCode ?? null,
      dto.paymentOption ?? 'FULL',
    ];
    const input = scope === 'PUBLIC' ? values : [scope, ...values];
    return createHash('sha256').update(JSON.stringify(input)).digest('hex');
  }

  private assertReferencePrefix(
    reference: string,
    prefix: 'HOLD-' | 'STAFF-HOLD-',
  ) {
    if (!reference.startsWith(prefix))
      throw new ConflictException(
        'Idempotency key was already used by a different checkout workflow',
      );
  }

  private assertFingerprint(
    existingFingerprint: string,
    fingerprint: string,
  ): void {
    if (existingFingerprint !== fingerprint)
      throw new ConflictException(
        'Idempotency key was already used for a different checkout hold',
      );
  }
}
