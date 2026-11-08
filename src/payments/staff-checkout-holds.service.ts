import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { MediaService } from '../media/media.service';
import { ImageFileValidator } from '../media/image-file.validator';
import { MediaProviderError, MediaUploadResult } from '../media/media.types';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentAccountsService } from '../settings/payment-accounts.service';
import { assertExternalReference } from '../common/payment-methods';
import { ReservationsService } from '../reservations/reservations.service';
import { ReservationManagementService } from '../reservations/reservation-management.service';
import { bookingPaymentSnapshotSchema } from '../reservations/booking-payment-snapshot';
import { PaymentsService } from './payments.service';
import { CheckoutHoldsService } from './checkout-holds.service';
import {
  StaffCheckoutHoldCompletionDto,
  StaffCheckoutHoldCompletionResponseDto,
  StartCheckoutHoldDto,
} from './dto/checkout-holds.dto';

const replaySelect = {
  id: true,
  reservationId: true,
  idempotencyFingerprint: true,
} satisfies Prisma.PaymentSelect;
type ReplayRecord = Prisma.PaymentGetPayload<{
  select: typeof replaySelect;
}>;

@Injectable()
export class StaffCheckoutHoldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly holds: CheckoutHoldsService,
    private readonly reservations: ReservationsService,
    private readonly management: ReservationManagementService,
    private readonly payments: PaymentsService,
    private readonly accounts: PaymentAccountsService,
    private readonly media: MediaService,
    private readonly validator: ImageFileValidator,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationPublisherService,
    @InjectPinoLogger(StaffCheckoutHoldsService.name)
    private readonly logger?: PinoLogger,
  ) {}

  start(
    actor: AccessTokenPayload,
    dto: StartCheckoutHoldDto,
    context: SessionContext,
  ) {
    return this.holds.startStaff(actor, dto, context);
  }

  findOne(reference: string) {
    return this.holds.findStaff(reference);
  }

  async complete(
    actor: AccessTokenPayload,
    reference: string,
    dto: StaffCheckoutHoldCompletionDto,
    file: Express.Multer.File | undefined,
    context: SessionContext,
  ): Promise<StaffCheckoutHoldCompletionResponseDto> {
    const startedAt = performance.now();
    assertExternalReference(dto.method, dto.externalReference);
    if (dto.method === 'CASH') {
      if (file)
        throw new BadRequestException(
          'Screenshots are only supported for online payments',
        );
    } else {
      if (!file?.buffer?.length)
        throw new BadRequestException('One payment proof file is required');
      this.validator.validate(file);
    }
    const fingerprint = this.fingerprint(reference, dto, file?.buffer);
    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      select: replaySelect,
    });
    const lookupDoneAt = performance.now();
    if (existing) {
      this.assertReplay(existing, fingerprint);
      const result = await this.result(existing.reservationId!, existing.id);
      this.logCompletionTiming({
        outcome: 'reused',
        totalMs: performance.now() - startedAt,
        lookupMs: lookupDoneAt - startedAt,
        responseMs: performance.now() - lookupDoneAt,
      });
      return result;
    }

    const paymentId = randomUUID();
    let uploaded: MediaUploadResult | undefined;
    if (file) {
      try {
        uploaded = await this.media.uploadAuthenticatedImage({
          file,
          target: {
            resourceType: 'staff-checkout-payment-evidence',
            resourceId: paymentId,
          },
        });
      } catch (error: unknown) {
        if (error instanceof MediaProviderError)
          throw new BadGatewayException('Private media storage upload failed');
        throw error;
      }
    }
    if (file && !uploaded)
      throw new BadGatewayException('Payment proof upload failed');
    const proof = uploaded;
    const uploadDoneAt = performance.now();

    let committed = false;
    let outcome: { reservationId: string; paymentId: string; reused: boolean };
    try {
      outcome = await this.prisma.$transaction(
        async (transaction) => {
          await transaction.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`payment-key:${dto.idempotencyKey}`}, 0))::text AS lock`,
          );
          const concurrent = await transaction.payment.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            select: replaySelect,
          });
          if (concurrent) {
            this.assertReplay(concurrent, fingerprint);
            return {
              reservationId: concurrent.reservationId!,
              paymentId: concurrent.id,
              reused: true,
            };
          }

          await this.reservations.expireStaleCheckoutHolds(transaction);
          const hold = await transaction.checkoutHold.findUnique({
            where: { reference },
            select: {
              id: true,
              reference: true,
              status: true,
              bookingSnapshot: true,
              requiredInitialAmount: true,
              expiresAt: true,
            },
          });
          if (!hold || !hold.reference.startsWith('STAFF-HOLD-'))
            throw new NotFoundException('Staff checkout hold not found');

          await transaction.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout-hold:${hold.id}`}, 0))::text AS lock`,
          );
          const lockedHold = await transaction.checkoutHold.findUnique({
            where: { id: hold.id },
            select: {
              id: true,
              status: true,
              packageId: true,
              packageType: true,
              startDate: true,
              endDate: true,
              guestCount: true,
              contactEmail: true,
              bookingSnapshot: true,
              totalAmount: true,
              paymentOption: true,
              downpaymentPercentage: true,
              requiredInitialAmount: true,
              expiresAt: true,
            },
          });
          if (!lockedHold)
            throw new NotFoundException('Staff checkout hold not found');
          if (
            lockedHold.status === 'EXPIRED' ||
            lockedHold.expiresAt.getTime() <= Date.now()
          ) {
            await transaction.reservationUnitAssignment.updateMany({
              where: {
                checkoutHoldId: lockedHold.id,
                blocksAvailability: true,
              },
              data: { blocksAvailability: false },
            });
            await transaction.checkoutHold.updateMany({
              where: { id: lockedHold.id, status: 'ACTIVE' },
              data: { status: 'EXPIRED', expiredAt: lockedHold.expiresAt },
            });
            await this.reservations.releaseVoucherForCheckoutHold(
              transaction,
              lockedHold.id,
              'Staff checkout hold expired',
            );
            throw new GoneException('Staff checkout hold has expired');
          }
          if (lockedHold.status !== 'ACTIVE')
            throw new ConflictException(
              'Staff checkout hold has already been completed',
            );

          const amount = new Prisma.Decimal(dto.amount);
          if (!amount.equals(lockedHold.requiredInitialAmount))
            throw new ConflictException(
              'Submitted amount does not match the staff checkout hold requirement',
            );
          const snapshot = bookingPaymentSnapshotSchema.parse(
            lockedHold.bookingSnapshot,
          );
          this.assertSnapshotIntegrity(lockedHold, snapshot);
          const classification = await this.accounts.resolveForPayment(
            transaction,
            dto.method,
            dto.paymentAccountId,
          );
          const reservation = await this.reservations.createFromCheckoutHold(
            transaction,
            lockedHold.id,
            snapshot,
            actor,
            context,
          );
          await transaction.payment.create({
            data: {
              id: paymentId,
              reference: `PAY-${randomBytes(8).toString('hex').toUpperCase()}`,
              reservationId: reservation.id,
              amount,
              purpose: 'RESERVATION_INITIAL',
              method: dto.method,
              ...(classification.receivingAccountId ? classification : {}),
              externalReference: dto.externalReference ?? null,
              note: 'Staff advance booking payment',
              receivedAt: new Date(),
              recordedByUserId: actor.sub,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: fingerprint,
              evidence: proof
                ? {
                    create: {
                      providerAssetId: proof.providerAssetId,
                      publicId: proof.publicId,
                      format: proof.format,
                      mimeType: proof.mimeType,
                      width: proof.width,
                      height: proof.height,
                      sizeBytes: proof.sizeBytes,
                    },
                  }
                : undefined,
            },
          });
          await transaction.checkoutHold.update({
            where: { id: lockedHold.id },
            data: { status: 'CONVERTED', convertedAt: new Date() },
          });
          await this.notifications?.publish(transaction, {
            actorUserId: actor.sub,
            action: 'RESERVATION_CREATED',
            targetType: 'RESERVATION',
            targetId: reservation.id,
            details: {
              checkoutHoldId: lockedHold.id,
              packageId: snapshot.package.id,
              packageType: snapshot.package.type,
              startDate: snapshot.stay.startDate,
              endDate: snapshot.stay.endDate,
              guestCount: snapshot.stay.guestCount,
              totalAmount: snapshot.pricing.totalAmount,
              status: 'CONFIRMED',
            },
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'checkout_hold.staff_completed',
              targetType: 'CHECKOUT_HOLD',
              targetId: lockedHold.id,
              details: {
                reference,
                reservationId: reservation.id,
                paymentId,
                amount: amount.toFixed(2),
                receivingAccountId: classification.receivingAccountId,
                method: dto.method,
              },
              context,
            },
            transaction,
          );
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'payment.recorded',
              targetType: 'PAYMENT',
              targetId: paymentId,
              details: {
                reservationId: reservation.id,
                amount: amount.toFixed(2),
                method: dto.method,
                receivingAccountId: classification.receivingAccountId,
                evidenceAttached: Boolean(proof),
              },
              context,
            },
            transaction,
          );
          await this.notifications?.publish(transaction, {
            actorUserId: actor.sub,
            action: 'payment.recorded',
            targetType: 'PAYMENT',
            targetId: paymentId,
            details: {
              reservationId: reservation.id,
              amount: amount.toFixed(2),
              method: dto.method,
              evidenceAttached: Boolean(proof),
            },
          });
          return { reservationId: reservation.id, paymentId, reused: false };
        },
        { timeout: 10_000 },
      );
      committed = !outcome.reused;
    } catch (error: unknown) {
      let winner: ReplayRecord | null = null;
      try {
        winner = await this.prisma.payment.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          select: replaySelect,
        });
      } catch {
        this.logger?.error(
          { paymentId },
          'Unable to reconcile failed staff checkout completion; evidence retained for recovery',
        );
        throw error;
      }
      if (winner) {
        this.assertReplay(winner, fingerprint);
        if (uploaded) await this.cleanup(uploaded.publicId, paymentId);
        return this.result(winner.reservationId!, winner.id);
      }
      if (uploaded) await this.cleanup(uploaded.publicId, paymentId);
      throw error;
    }
    const transactionDoneAt = performance.now();
    if (!committed && uploaded)
      await this.cleanup(uploaded.publicId, paymentId);
    const result = await this.result(outcome.reservationId, outcome.paymentId);
    this.logCompletionTiming({
      outcome: committed ? 'created' : 'reused',
      totalMs: performance.now() - startedAt,
      lookupMs: lookupDoneAt - startedAt,
      uploadMs: uploadDoneAt - lookupDoneAt,
      transactionMs: transactionDoneAt - uploadDoneAt,
      responseMs: performance.now() - transactionDoneAt,
    });
    return result;
  }

  private logCompletionTiming(timing: {
    outcome: 'created' | 'reused';
    totalMs: number;
    lookupMs: number;
    uploadMs?: number;
    transactionMs?: number;
    responseMs: number;
  }): void {
    this.logger?.info(
      {
        event: 'staff_checkout_completion_timing',
        outcome: timing.outcome,
        totalMs: Math.round(timing.totalMs),
        lookupMs: Math.round(timing.lookupMs),
        uploadMs:
          timing.uploadMs === undefined
            ? undefined
            : Math.round(timing.uploadMs),
        transactionMs:
          timing.transactionMs === undefined
            ? undefined
            : Math.round(timing.transactionMs),
        responseMs: Math.round(timing.responseMs),
      },
      'Staff checkout completion timing',
    );
  }

  private async result(
    reservationId: string,
    paymentId: string,
  ): Promise<StaffCheckoutHoldCompletionResponseDto> {
    const [reservation, history] = await Promise.all([
      this.management.findOne(reservationId),
      this.payments.findHistory(reservationId),
    ]);
    const payment = history.payments.find((entry) => entry.id === paymentId);
    if (!payment)
      throw new ConflictException('Completed payment could not be loaded');
    return {
      reservation,
      payment: { payment, paymentSummary: history.paymentSummary },
    };
  }

  private fingerprint(
    reference: string,
    dto: StaffCheckoutHoldCompletionDto,
    file?: Buffer,
  ) {
    return createHash('sha256')
      .update(
        JSON.stringify([
          'STAFF_CHECKOUT_COMPLETION',
          reference,
          dto.amount,
          dto.method,
          dto.paymentAccountId,
          dto.externalReference,
        ]),
      )
      .update(file ?? Buffer.alloc(0))
      .digest('hex');
  }

  private assertReplay(record: ReplayRecord, fingerprint: string) {
    if (record.idempotencyFingerprint !== fingerprint || !record.reservationId)
      throw new ConflictException(
        'Idempotency key was already used for a different staff payment',
      );
  }

  private assertSnapshotIntegrity(
    hold: {
      packageId: string;
      packageType: string;
      startDate: Date;
      endDate: Date;
      guestCount: number;
      contactEmail: string;
      totalAmount: Prisma.Decimal;
      paymentOption: string;
      downpaymentPercentage: number;
    },
    snapshot: ReturnType<typeof bookingPaymentSnapshotSchema.parse>,
  ) {
    const expectedInitialAmount =
      hold.paymentOption === 'FULL'
        ? hold.totalAmount
        : hold.totalAmount
            .mul(hold.downpaymentPercentage)
            .div(100)
            .toDecimalPlaces(2);
    const snapshotInitialAmount = snapshot.policy.fullPaymentRequired
      ? new Prisma.Decimal(snapshot.pricing.totalAmount)
      : new Prisma.Decimal(snapshot.pricing.totalAmount)
          .mul(snapshot.policy.downpaymentPercentage ?? 50)
          .div(100)
          .toDecimalPlaces(2);
    if (
      snapshot.package.id !== hold.packageId ||
      snapshot.package.type !== hold.packageType ||
      snapshot.stay.startDate !== hold.startDate.toISOString().slice(0, 10) ||
      snapshot.stay.endDate !== hold.endDate.toISOString().slice(0, 10) ||
      snapshot.stay.guestCount !== hold.guestCount ||
      snapshot.contact.email !== hold.contactEmail ||
      snapshot.pricing.totalAmount !== hold.totalAmount.toFixed(2) ||
      (snapshot.policy.fullPaymentRequired ? 'FULL' : 'DOWNPAYMENT') !==
        hold.paymentOption ||
      !snapshotInitialAmount.equals(expectedInitialAmount)
    )
      throw new ConflictException(
        'Saved staff checkout details do not match the hold requirement',
      );
  }

  private async cleanup(publicId: string, paymentId: string) {
    try {
      await this.media.deleteAuthenticatedImage(publicId);
    } catch {
      this.logger?.error(
        { paymentId },
        'Failed to clean up unpersisted staff checkout evidence',
      );
    }
  }
}
