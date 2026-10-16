import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
  ) {}

  async start(
    dto: StartCheckoutHoldDto,
    context: SessionContext,
  ): Promise<CheckoutHoldResponseDto> {
    const record = await this.startInternal(dto, context, {
      referencePrefix: 'HOLD-',
      fingerprintScope: 'PUBLIC',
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
    },
  ): Promise<HoldRecord> {
    const fingerprint = this.fingerprint(dto, options.fingerprintScope);
    const existing = await this.prisma.$transaction(async (transaction) => {
      await this.reservations.expireStaleCheckoutHolds(transaction);
      return transaction.checkoutHold.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
        select: holdSelect,
      });
    });
    if (existing) {
      this.assertFingerprint(existing.idempotencyFingerprint, fingerprint);
      this.assertReferencePrefix(existing.reference, options.referencePrefix);
      return existing;
    }

    const id = randomUUID();
    const record = await this.prisma.$transaction(
      async (transaction) => {
        await transaction.$queryRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout-hold-key:${dto.idempotencyKey}`}, 0))::text AS lock`,
        );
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
          return concurrent;
        }

        await this.reservations.expireStaleCheckoutHolds(transaction);
        const { snapshot, available } =
          await this.reservations.preparePaymentRequest(transaction, dto);
        if (!available)
          throw new ConflictException(
            'The selected package is no longer available for these dates',
          );
        const unitIds = await this.reservations.selectUnitsForSnapshot(
          transaction,
          snapshot,
        );
        if (unitIds === null)
          throw new ConflictException(
            'The selected accommodation units are no longer available',
          );
        const settings =
          await this.reservations.getCheckoutSettings(transaction);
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
        const expiresAt = new Date(
          Date.now() + settings.checkoutHoldMinutes * 60_000,
        );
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
        return record;
      },
      { timeout: 10_000 },
    );
    return record;
  }

  async findOne(reference: string): Promise<CheckoutHoldResponseDto> {
    const record = await this.findRecord(reference);
    if (!record.reference.startsWith('HOLD-'))
      throw new NotFoundException('Checkout hold not found');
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
