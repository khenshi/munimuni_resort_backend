import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { SessionContext } from '../auth/auth.types';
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
    const fingerprint = this.fingerprint(dto);
    const existing = await this.prisma.$transaction(async (transaction) => {
      await this.reservations.expireStaleCheckoutHolds(transaction);
      return transaction.checkoutHold.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
        select: holdSelect,
      });
    });
    if (existing) {
      this.assertFingerprint(existing.idempotencyFingerprint, fingerprint);
      return this.toResponse(existing);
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
            reference: `HOLD-${randomBytes(8).toString('hex').toUpperCase()}`,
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
    return this.toResponse(record);
  }

  async findOne(reference: string): Promise<CheckoutHoldResponseDto> {
    const record = await this.prisma.$transaction(async (transaction) => {
      await this.reservations.expireStaleCheckoutHolds(transaction);
      return transaction.checkoutHold.findUnique({
        where: { reference },
        select: holdSelect,
      });
    });
    if (!record) throw new NotFoundException('Checkout hold not found');
    return this.toResponse(record);
  }

  toResponse(record: HoldRecord): CheckoutHoldResponseDto {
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

  private fingerprint(dto: StartCheckoutHoldDto): string {
    return createHash('sha256')
      .update(
        JSON.stringify([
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
        ]),
      )
      .digest('hex');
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
