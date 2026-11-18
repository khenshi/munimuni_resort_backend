import { receivingAccountSnapshotSchema } from '../settings/dto/payment-accounts.dto';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MediaService } from '../media/media.service';
import { ImageFileValidator } from '../media/image-file.validator';
import { MediaUploadResult } from '../media/media.types';
import { BookingManagementService } from '../booking-management/booking-management.service';
import { bookingFinancialSelect } from './payment-summary';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadRequestException,
  ConflictException,
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { ReservationStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentAccountsService } from '../settings/payment-accounts.service';
import { assertExternalReference } from '../common/payment-methods';
import {
  PaymentHistoryResponseDto,
  PaymentMutationResponseDto,
  RecordRefundDto,
  RecordPaymentDto,
  RecordBookingChangePaymentDto,
  RecordPaymentResponseDto,
  VoidFinancialRecordDto,
} from './dto/payments.dto';
import {
  calculatePaymentSummary,
  toPaymentSummaryResponse,
} from './payment-summary';

const staffSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
} satisfies Prisma.UserSelect;

const refundSelect = {
  settlementId: true,
  evidence: { select: { id: true } },
  id: true,
  paymentId: true,
  reference: true,
  amount: true,
  method: true,
  payoutAccountId: true,
  payoutAccountSnapshot: true,
  externalReference: true,
  reason: true,
  refundedAt: true,
  recordedBy: { select: staffSelect },
  voidedAt: true,
  voidReason: true,
  voidedBy: { select: staffSelect },
  idempotencyFingerprint: true,
  createdAt: true,
} satisfies Prisma.PaymentRefundSelect;

const paymentSelect = {
  id: true,
  reference: true,
  reservationId: true,
  purpose: true,
  additionalChargeId: true,
  equipmentRentalId: true,
  amount: true,
  method: true,
  receivingAccountId: true,
  receivingAccountSnapshot: true,
  externalReference: true,
  note: true,
  receivedAt: true,
  recordedBy: { select: staffSelect },
  voidedAt: true,
  voidReason: true,
  voidedBy: { select: staffSelect },
  idempotencyFingerprint: true,
  refunds: {
    select: refundSelect,
    orderBy: [{ refundedAt: 'asc' as const }, { id: 'asc' as const }],
  },
  createdAt: true,
} satisfies Prisma.PaymentSelect;

const reservationFinancialSelect = {
  id: true,
  bookingReference: true,
  ...bookingFinancialSelect,
  totalAmount: true,
  additionalCharges: { select: { subtotal: true } },
  status: true,
  payments: {
    select: paymentSelect,
    orderBy: [{ receivedAt: 'asc' as const }, { id: 'asc' as const }],
  },
  equipmentRentals: {
    select: {
      payments: {
        select: paymentSelect,
        orderBy: [{ receivedAt: 'asc' as const }, { id: 'asc' as const }],
      },
    },
  },
} satisfies Prisma.ReservationSelect;

type PaymentRecord = Prisma.PaymentGetPayload<{ select: typeof paymentSelect }>;
type RefundRecord = Prisma.PaymentRefundGetPayload<{
  select: typeof refundSelect;
}>;
type FinancialReservation = Prisma.ReservationGetPayload<{
  select: typeof reservationFinancialSelect;
}>;
type PaymentDatabase = Pick<
  Prisma.TransactionClient,
  | 'reservation'
  | 'reservationAdditionalCharge'
  | 'bookingChange'
  | 'payment'
  | 'paymentRefund'
  | '$queryRaw'
  | 'auditLog'
>;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: PaymentAccountsService,
    @Optional() private readonly notifications?: NotificationPublisherService,
    @Optional() private readonly media?: MediaService,
    @Optional() private readonly imageValidator?: ImageFileValidator,
    @Optional()
    @InjectPinoLogger(PaymentsService.name)
    private readonly logger?: PinoLogger,
    @Optional() private readonly bookingChanges?: BookingManagementService,
  ) {}

  async findHistory(reservationId: string): Promise<PaymentHistoryResponseDto> {
    const reservation = await this.findReservation(this.prisma, reservationId);
    if (!reservation) throw new NotFoundException('Reservation not found');
    return this.toHistoryResponse(reservation);
  }

  async record(
    actor: AccessTokenPayload,
    reservationId: string,
    dto: RecordPaymentDto,
    context: SessionContext,
  ): Promise<RecordPaymentResponseDto> {
    const fingerprint = this.fingerprint(reservationId, dto);
    try {
      return await this.prisma.$transaction(
        async (transaction) => {
          await this.lockReservation(transaction, reservationId);

          if (dto.idempotencyKey) {
            const existing = await transaction.payment.findUnique({
              where: { idempotencyKey: dto.idempotencyKey },
              select: paymentSelect,
            });
            if (existing) {
              return this.resolveExisting(
                transaction,
                existing,
                reservationId,
                fingerprint,
              );
            }
          }

          const reservation = await this.findReservation(
            transaction,
            reservationId,
          );
          if (!reservation)
            throw new NotFoundException('Reservation not found');
          if (
            reservation.status !== ReservationStatus.CONFIRMED &&
            reservation.status !== ReservationStatus.CHECKED_IN
          ) {
            throw new BadRequestException(
              'Only confirmed or checked-in reservations can receive payments',
            );
          }

          const before = calculatePaymentSummary(reservation);
          const amount = new Prisma.Decimal(dto.amount);
          const purpose = dto.purpose ?? 'RESERVATION_BALANCE';
          assertExternalReference(dto.method, dto.externalReference);
          const classification = await this.accounts.resolveForPayment(
            transaction,
            dto.method,
            dto.paymentAccountId,
          );
          if (purpose === 'RESERVATION_ADDITIONAL') {
            if (!dto.additionalChargeId) {
              throw new BadRequestException(
                'An additional charge is required for this payment purpose',
              );
            }
            const charge =
              await transaction.reservationAdditionalCharge.findFirst({
                where: { id: dto.additionalChargeId, reservationId },
                select: { subtotal: true },
              });
            if (!charge)
              throw new NotFoundException('Additional charge not found');
            const paidForCharge = await transaction.payment.aggregate({
              where: {
                additionalChargeId: dto.additionalChargeId,
                voidedAt: null,
              },
              _sum: { amount: true },
            });
            const alreadyPaid =
              paidForCharge._sum.amount ?? new Prisma.Decimal(0);
            if (
              !amount.equals(
                new Prisma.Decimal(charge.subtotal).sub(alreadyPaid),
              )
            ) {
              throw new ConflictException(
                'Additional charge payment must settle the exact remaining charge',
              );
            }
          }
          if (amount.greaterThan(before.balanceDue)) {
            throw new ConflictException(
              'Payment exceeds the reservation balance',
            );
          }

          const payment = await transaction.payment.create({
            data: {
              reference: this.generateReference(),
              reservationId,
              amount,
              purpose,
              additionalChargeId: dto.additionalChargeId ?? null,
              method: dto.method,
              ...(classification.receivingAccountId ? classification : {}),
              externalReference: dto.externalReference ?? null,
              note: dto.note ?? null,
              receivedAt: new Date(dto.receivedAt),
              recordedByUserId: actor.sub,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: dto.idempotencyKey
                ? fingerprint
                : undefined,
            },
            select: paymentSelect,
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'payment.recorded',
              targetType: 'PAYMENT',
              targetId: payment.id,
              details: {
                reservationId,
                reference: payment.reference,
                amount: payment.amount.toFixed(2),
                method: payment.method,
              },
              context,
            },
            transaction,
          );
          await this.notifications?.publish(transaction, {
            actorUserId: actor.sub,
            action: 'payment.recorded',
            targetType: 'PAYMENT',
            targetId: payment.id,
            details: {
              reservationId,
              reference: payment.reference,
              amount: payment.amount.toFixed(2),
              method: payment.method,
            },
          });
          return {
            payment: this.toPaymentResponse(payment),
            paymentSummary: toPaymentSummaryResponse(
              calculatePaymentSummary({
                ...reservation,
                payments: [...reservation.payments, payment],
              }),
            ),
          };
        },
        { timeout: 10_000 },
      );
    } catch (error: unknown) {
      return this.resolveConcurrentIdempotency(
        error,
        dto.idempotencyKey,
        reservationId,
        fingerprint,
      );
    }
  }

  async recordBookingChangePayment(
    actor: AccessTokenPayload,
    changeId: string,
    dto: RecordBookingChangePaymentDto,
    context: SessionContext,
  ) {
    const bookingChanges = this.bookingChanges;
    if (!bookingChanges)
      throw new ConflictException('Booking change payments are unavailable');
    const fingerprint = this.bookingChangePaymentFingerprint(changeId, dto);

    await this.prisma.$transaction(
      async (transaction) => {
        const owner = await transaction.bookingChange.findUnique({
          where: { id: changeId },
          select: { reservationId: true },
        });
        if (!owner) throw new NotFoundException('Booking change not found');
        await this.lockReservation(transaction, owner.reservationId);

        if (dto.idempotencyKey) {
          const existing = await transaction.payment.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            select: paymentSelect,
          });
          if (existing) {
            if (
              existing.reservationId !== owner.reservationId ||
              existing.idempotencyFingerprint !== fingerprint
            )
              throw new ConflictException(
                'Idempotency key was already used for a different payment request',
              );
            const change = await transaction.bookingChange.findUnique({
              where: { id: changeId },
            });
            if (change?.status !== 'APPROVED')
              throw new ConflictException(
                'Payment was recorded but the booking change is not finalized',
              );
            return;
          }
        }

        const change = await transaction.bookingChange.findUnique({
          where: { id: changeId },
          select: {
            id: true,
            status: true,
            paymentRequiredAmount: true,
            paymentFullAmount: true,
            paymentDueAt: true,
          },
        });
        if (!change) throw new NotFoundException('Booking change not found');
        if (change.status !== 'AWAITING_PAYMENT')
          throw new ConflictException(
            'Booking change is no longer awaiting payment',
          );
        if (!change.paymentDueAt || change.paymentDueAt.getTime() <= Date.now())
          throw new ConflictException(
            'Booking change payment window has expired',
          );
        const amount = new Prisma.Decimal(dto.amount);
        if (
          !change.paymentRequiredAmount ||
          !change.paymentFullAmount ||
          (!amount.equals(change.paymentRequiredAmount) &&
            !amount.equals(change.paymentFullAmount))
        )
          throw new ConflictException(
            'Payment amount is not accepted for this change',
          );

        const reservation = await this.findReservation(
          transaction,
          owner.reservationId,
        );
        if (!reservation) throw new NotFoundException('Reservation not found');
        if (reservation.status !== ReservationStatus.CONFIRMED)
          throw new BadRequestException(
            'Only confirmed reservations can receive booking change payments',
          );
        const classification = await this.accounts.resolveForPayment(
          transaction,
          dto.method,
          dto.paymentAccountId,
        );
        const payment = await transaction.payment.create({
          data: {
            reference: this.generateReference(),
            reservationId: owner.reservationId,
            amount,
            purpose: 'RESERVATION_BALANCE',
            method: dto.method,
            ...(classification.receivingAccountId ? classification : {}),
            externalReference: dto.externalReference ?? null,
            note: dto.note ?? null,
            receivedAt: new Date(dto.receivedAt),
            recordedByUserId: actor.sub,
            idempotencyKey: dto.idempotencyKey,
            idempotencyFingerprint: dto.idempotencyKey
              ? fingerprint
              : undefined,
          },
          select: paymentSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'payment.recorded',
            targetType: 'PAYMENT',
            targetId: payment.id,
            details: {
              reservationId: owner.reservationId,
              bookingChangeId: changeId,
              reference: payment.reference,
              amount: payment.amount.toFixed(2),
              method: payment.method,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'payment.recorded',
          targetType: 'PAYMENT',
          targetId: payment.id,
          details: {
            reservationId: owner.reservationId,
            bookingChangeId: changeId,
            reference: payment.reference,
            amount: payment.amount.toFixed(2),
            method: payment.method,
          },
        });
        await bookingChanges.finalizePaymentGatedAmendment(
          transaction,
          changeId,
          actor.sub,
          payment.id,
          amount,
        );
      },
      { timeout: 10_000 },
    );

    return bookingChanges.findOne(changeId);
  }

  async voidPayment(
    actor: AccessTokenPayload,
    paymentId: string,
    dto: VoidFinancialRecordDto,
    context: SessionContext,
  ): Promise<PaymentMutationResponseDto> {
    const owner = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: { reservationId: true },
    });
    if (!owner) throw new NotFoundException('Payment not found');
    const reservationId = this.requireReservationId(owner.reservationId);

    return this.prisma.$transaction(
      async (transaction) => {
        await this.lockReservation(transaction, reservationId);
        const reservation = await this.requireReservation(
          transaction,
          reservationId,
        );
        const payment = reservation.payments.find(({ id }) => id === paymentId);
        if (!payment) throw new NotFoundException('Payment not found');
        if (payment.voidedAt) {
          return this.toMutationResponse(reservation, payment);
        }
        if (
          reservation.settlements?.some((s) =>
            s.agreedAmount.greaterThan(
              s.refunds
                .filter((r) => !r.voidedAt)
                .reduce((v, r) => v.add(r.amount), new Prisma.Decimal(0)),
            ),
          )
        )
          throw new ConflictException(
            'Payment cannot be voided while a refund is owed',
          );
        if (payment.refunds.some(({ voidedAt }) => !voidedAt)) {
          throw new ConflictException(
            'Payment cannot be voided while it has active refunds',
          );
        }

        const updated = await transaction.payment.update({
          where: { id: paymentId },
          data: {
            voidedAt: new Date(),
            voidedByUserId: actor.sub,
            voidReason: dto.reason,
          },
          select: paymentSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'payment.voided',
            targetType: 'PAYMENT',
            targetId: paymentId,
            details: {
              reservationId,
              reference: payment.reference,
              amount: payment.amount.toFixed(2),
              reasonProvided: true,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'payment.voided',
          targetType: 'PAYMENT',
          targetId: paymentId,
          details: {
            reservationId,
            reference: payment.reference,
            amount: payment.amount.toFixed(2),
            reasonProvided: true,
          },
        });
        return this.toMutationResponse(
          {
            ...reservation,
            payments: reservation.payments.map((entry) =>
              entry.id === paymentId ? updated : entry,
            ),
          },
          updated,
        );
      },
      { timeout: 10_000 },
    );
  }

  async recordRefund(
    actor: AccessTokenPayload,
    paymentId: string,
    dto: RecordRefundDto,
    context: SessionContext,
    file?: Express.Multer.File,
  ): Promise<PaymentMutationResponseDto> {
    const owner = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      select: { reservationId: true },
    });
    if (!owner) throw new NotFoundException('Payment not found');
    const reservationId = this.requireReservationId(owner.reservationId);
    assertExternalReference(
      dto.method,
      dto.externalReference,
      'Online refunds require a reference',
    );
    if (file && !dto.idempotencyKey)
      throw new BadRequestException(
        'Evidence uploads require an idempotency key',
      );
    if (file) this.imageValidator!.validate(file);
    const fingerprint = this.refundFingerprint(paymentId, dto, file);
    const existing = dto.idempotencyKey
      ? await this.prisma.paymentRefund.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          select: refundSelect,
        })
      : null;
    if (existing)
      return this.prisma.$transaction((tx) =>
        this.resolveExistingRefund(
          tx,
          existing,
          paymentId,
          reservationId,
          fingerprint,
        ),
      );
    let uploaded: MediaUploadResult | undefined;
    if (file)
      uploaded = await this.media!.uploadAuthenticatedImage({
        file,
        target: { resourceType: 'refund-evidence', resourceId: paymentId },
      });

    let persisted = false;
    try {
      const result = await this.prisma.$transaction(
        async (transaction) => {
          await this.lockReservation(transaction, reservationId);
          if (dto.idempotencyKey) {
            const existing = await transaction.paymentRefund.findUnique({
              where: { idempotencyKey: dto.idempotencyKey },
              select: refundSelect,
            });
            if (existing) {
              return this.resolveExistingRefund(
                transaction,
                existing,
                paymentId,
                reservationId,
                fingerprint,
              );
            }
          }

          const reservation = await this.requireReservation(
            transaction,
            reservationId,
          );
          if (reservation.status === 'CHECKED_OUT')
            throw new ConflictException(
              'Refund payouts cannot be recorded after checkout',
            );
          const payment = reservation.payments.find(
            ({ id }) => id === paymentId,
          );
          if (!payment) throw new NotFoundException('Payment not found');
          if (payment.voidedAt) {
            throw new BadRequestException('Voided payments cannot be refunded');
          }
          const activeRefunds = payment.refunds.reduce(
            (sum, refund) => (refund.voidedAt ? sum : sum.add(refund.amount)),
            new Prisma.Decimal(0),
          );
          let settlementRemaining: Prisma.Decimal | undefined;
          if (dto.settlementId) {
            const settlement = await transaction.bookingSettlement.findUnique({
              where: { id: dto.settlementId },
              include: { refunds: true },
            });
            if (!settlement || settlement.reservationId !== reservationId)
              throw new BadRequestException(
                'Settlement does not belong to this booking',
              );
            if (
              settlement.refundTiming === 'CHECK_IN_DAY' &&
              settlement.refundDueAt &&
              new Date(dto.refundedAt).getTime() <
                settlement.refundDueAt.getTime()
            )
              throw new ConflictException(
                'This refund is scheduled for the check-in day',
              );
            settlementRemaining = settlement.agreedAmount.sub(
              settlement.refunds
                .filter((r) => !r.voidedAt)
                .reduce((v, r) => v.add(r.amount), new Prisma.Decimal(0)),
            );
          } else if (reservation.settlements?.length) {
            throw new BadRequestException(
              'Link this refund to an outstanding settlement',
            );
          }
          const refundable = payment.amount.sub(activeRefunds);
          const amount = new Prisma.Decimal(dto.amount);
          if (
            amount.greaterThan(refundable) ||
            (settlementRemaining && amount.greaterThan(settlementRemaining))
          ) {
            throw new ConflictException(
              'Refund exceeds the payment refundable amount',
            );
          }
          const payout = await this.accounts.resolveForPayment(
            transaction,
            dto.method,
            dto.paymentAccountId,
          );

          const refund = await transaction.paymentRefund.create({
            data: {
              reference: this.generateRefundReference(),
              paymentId,
              settlementId: dto.settlementId,
              ...(uploaded
                ? {
                    evidence: {
                      create: {
                        providerAssetId: uploaded.providerAssetId,
                        publicId: uploaded.publicId,
                        format: uploaded.format,
                        mimeType: uploaded.mimeType,
                        width: uploaded.width,
                        height: uploaded.height,
                        sizeBytes: uploaded.sizeBytes,
                      },
                    },
                  }
                : {}),
              amount,
              method: dto.method,
              ...(payout.receivingAccountId
                ? {
                    payoutAccountId: payout.receivingAccountId,
                    payoutAccountSnapshot: payout.receivingAccountSnapshot,
                  }
                : {}),
              externalReference: dto.externalReference ?? null,
              reason: dto.reason,
              refundedAt: new Date(dto.refundedAt),
              recordedByUserId: actor.sub,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: dto.idempotencyKey
                ? fingerprint
                : undefined,
            },
            select: refundSelect,
          });
          persisted = true;
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'payment.refund_recorded',
              targetType: 'PAYMENT_REFUND',
              targetId: refund.id,
              details: {
                paymentId,
                reference: refund.reference,
                amount: refund.amount.toFixed(2),
                method: refund.method,
                reasonProvided: true,
              },
              context,
            },
            transaction,
          );
          await this.notifications?.publish(transaction, {
            actorUserId: actor.sub,
            action: 'payment.refund_recorded',
            targetType: 'PAYMENT_REFUND',
            targetId: refund.id,
            details: {
              paymentId,
              reference: refund.reference,
              amount: refund.amount.toFixed(2),
              method: refund.method,
              reasonProvided: true,
            },
          });
          const updatedPayment = {
            ...payment,
            refunds: [...payment.refunds, refund],
          };
          return this.toMutationResponse(
            {
              ...reservation,
              settlements:
                reservation.settlements?.map((s) =>
                  s.id === dto.settlementId
                    ? { ...s, refunds: [...s.refunds, refund] }
                    : s,
                ) ?? [],
              payments: reservation.payments.map((entry) =>
                entry.id === paymentId ? updatedPayment : entry,
              ),
            },
            updatedPayment,
          );
        },
        { timeout: 10_000 },
      );
      if (uploaded && !persisted) {
        try {
          await this.media!.deleteAuthenticatedImage(uploaded.publicId);
        } catch {
          this.logger?.warn({ event: 'refund_evidence_cleanup_failed' });
        }
      }
      return result;
    } catch (error: unknown) {
      if (uploaded) {
        try {
          await this.media!.deleteAuthenticatedImage(uploaded.publicId);
        } catch {
          this.logger?.warn({ event: 'refund_evidence_cleanup_failed' });
        }
      }
      return this.resolveConcurrentRefundIdempotency(
        error,
        dto.idempotencyKey,
        paymentId,
        reservationId,
        fingerprint,
      );
    }
  }

  async voidRefund(
    actor: AccessTokenPayload,
    refundId: string,
    dto: VoidFinancialRecordDto,
    context: SessionContext,
  ): Promise<PaymentMutationResponseDto> {
    const owner = await this.prisma.paymentRefund.findUnique({
      where: { id: refundId },
      select: { paymentId: true, payment: { select: { reservationId: true } } },
    });
    if (!owner) throw new NotFoundException('Refund not found');
    const reservationId = this.requireReservationId(
      owner.payment.reservationId,
    );

    return this.prisma.$transaction(
      async (transaction) => {
        await this.lockReservation(transaction, reservationId);
        const reservation = await this.requireReservation(
          transaction,
          reservationId,
        );
        const payment = reservation.payments.find(
          ({ id }) => id === owner.paymentId,
        );
        const refund = payment?.refunds.find(({ id }) => id === refundId);
        if (!payment || !refund)
          throw new NotFoundException('Refund not found');
        if (refund.voidedAt) {
          return this.toMutationResponse(reservation, payment);
        }

        const updatedRefund = await transaction.paymentRefund.update({
          where: { id: refundId },
          data: {
            voidedAt: new Date(),
            voidedByUserId: actor.sub,
            voidReason: dto.reason,
          },
          select: refundSelect,
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'payment.refund_voided',
            targetType: 'PAYMENT_REFUND',
            targetId: refundId,
            details: {
              paymentId: payment.id,
              reference: refund.reference,
              amount: refund.amount.toFixed(2),
              reasonProvided: true,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'payment.refund_voided',
          targetType: 'PAYMENT_REFUND',
          targetId: refundId,
          details: {
            paymentId: payment.id,
            reference: refund.reference,
            amount: refund.amount.toFixed(2),
            reasonProvided: true,
          },
        });
        const updatedPayment = {
          ...payment,
          refunds: payment.refunds.map((entry) =>
            entry.id === refundId ? updatedRefund : entry,
          ),
        };
        return this.toMutationResponse(
          {
            ...reservation,
            settlements:
              reservation.settlements?.map((s) =>
                s.id === refund.settlementId
                  ? {
                      ...s,
                      refunds: s.refunds.map((r) =>
                        r.id === refundId
                          ? { ...r, voidedAt: updatedRefund.voidedAt }
                          : r,
                      ),
                    }
                  : s,
              ) ?? [],
            payments: reservation.payments.map((entry) =>
              entry.id === payment.id ? updatedPayment : entry,
            ),
          },
          updatedPayment,
        );
      },
      { timeout: 10_000 },
    );
  }

  private async resolveConcurrentIdempotency(
    error: unknown,
    idempotencyKey: string | undefined,
    reservationId: string,
    fingerprint: string,
  ): Promise<RecordPaymentResponseDto> {
    if (!idempotencyKey || !this.isUniqueConstraintError(error)) throw error;
    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey },
      select: paymentSelect,
    });
    if (!existing) throw error;
    return this.resolveExisting(
      this.prisma,
      existing,
      reservationId,
      fingerprint,
    );
  }

  private async resolveConcurrentRefundIdempotency(
    error: unknown,
    idempotencyKey: string | undefined,
    paymentId: string,
    reservationId: string,
    fingerprint: string,
  ): Promise<PaymentMutationResponseDto> {
    if (!idempotencyKey || !this.isUniqueConstraintError(error)) throw error;
    const existing = await this.prisma.paymentRefund.findUnique({
      where: { idempotencyKey },
      select: refundSelect,
    });
    if (!existing) throw error;
    return this.resolveExistingRefund(
      this.prisma,
      existing,
      paymentId,
      reservationId,
      fingerprint,
    );
  }

  private async resolveExistingRefund(
    database: PaymentDatabase,
    existing: RefundRecord,
    paymentId: string,
    reservationId: string,
    fingerprint: string,
  ): Promise<PaymentMutationResponseDto> {
    if (
      existing.paymentId !== paymentId ||
      existing.idempotencyFingerprint !== fingerprint
    ) {
      throw new ConflictException(
        'Idempotency key was already used for a different refund request',
      );
    }
    const reservation = await this.requireReservation(database, reservationId);
    const payment = reservation.payments.find(({ id }) => id === paymentId);
    if (!payment) throw new NotFoundException('Payment not found');
    return this.toMutationResponse(reservation, payment);
  }

  private async resolveExisting(
    database: PaymentDatabase,
    existing: PaymentRecord,
    reservationId: string,
    fingerprint: string,
  ): Promise<RecordPaymentResponseDto> {
    if (
      existing.reservationId !== reservationId ||
      existing.idempotencyFingerprint !== fingerprint
    ) {
      throw new ConflictException(
        'Idempotency key was already used for a different payment request',
      );
    }
    const reservation = await this.findReservation(database, reservationId);
    if (!reservation) throw new NotFoundException('Reservation not found');
    return {
      payment: this.toPaymentResponse(existing),
      paymentSummary: toPaymentSummaryResponse(
        calculatePaymentSummary(reservation),
      ),
    };
  }

  private findReservation(database: PaymentDatabase, reservationId: string) {
    return database.reservation.findUnique({
      where: { id: reservationId },
      select: reservationFinancialSelect,
    });
  }

  private async requireReservation(
    database: PaymentDatabase,
    reservationId: string,
  ): Promise<FinancialReservation> {
    const reservation = await this.findReservation(database, reservationId);
    if (!reservation) throw new NotFoundException('Reservation not found');
    return reservation;
  }

  private toHistoryResponse(
    reservation: FinancialReservation,
  ): PaymentHistoryResponseDto {
    return {
      financialAdjustmentsTotal: (reservation.financialAdjustments ?? [])
        .reduce((v, x) => v.add(x.amount), new Prisma.Decimal(0))
        .toFixed(2),
      refundSettlements: (reservation.settlements ?? []).map((x) => {
        const refunded = x.refunds
          .filter((r) => !r.voidedAt)
          .reduce((v, r) => v.add(r.amount), new Prisma.Decimal(0));
        return {
          id: x.id,
          changeId: x.changeId,
          agreedAmount: x.agreedAmount.toFixed(2),
          retainedFee: x.retainedFee.toFixed(2),
          refundTiming: x.refundTiming ?? null,
          refundDueAt: x.refundDueAt?.toISOString() ?? null,
          refundedAmount: refunded.toFixed(2),
          remainingAmount: x.agreedAmount.sub(refunded).toFixed(2),
        };
      }),
      reservation: {
        id: reservation.id,
        bookingReference: reservation.bookingReference,
        totalAmount: reservation.totalAmount.toFixed(2),
        additionalChargesTotal: (reservation.additionalCharges ?? [])
          .reduce(
            (sum, charge) => sum.add(charge.subtotal),
            new Prisma.Decimal(0),
          )
          .toFixed(2),
      },
      paymentSummary: toPaymentSummaryResponse(
        calculatePaymentSummary(reservation),
      ),
      payments: reservation.payments
        .map((payment) => this.toPaymentResponse(payment))
        .concat(
          (reservation.equipmentRentals ?? []).flatMap((rental) =>
            rental.payments.map((payment) => this.toPaymentResponse(payment)),
          ),
        ),
    };
  }

  private toMutationResponse(
    reservation: FinancialReservation,
    payment: PaymentRecord,
  ): PaymentMutationResponseDto {
    return {
      payment: this.toPaymentResponse(payment),
      paymentSummary: toPaymentSummaryResponse(
        calculatePaymentSummary(reservation),
      ),
    };
  }

  private toPaymentResponse(payment: PaymentRecord) {
    return {
      id: payment.id,
      reference: payment.reference,
      amount: payment.amount.toFixed(2),
      purpose: payment.purpose,
      additionalChargeId: payment.additionalChargeId,
      equipmentRentalId: payment.equipmentRentalId,
      method: payment.method,
      receivingAccountId: payment.receivingAccountId ?? null,
      receivingAccountSnapshot: payment.receivingAccountSnapshot
        ? receivingAccountSnapshotSchema.parse(payment.receivingAccountSnapshot)
        : null,
      externalReference: payment.externalReference,
      note: payment.note,
      receivedAt: payment.receivedAt.toISOString(),
      recordedBy: payment.recordedBy,
      voidedAt: payment.voidedAt?.toISOString() ?? null,
      voidReason: payment.voidReason,
      voidedBy: payment.voidedBy,
      refunds: payment.refunds.map((refund) => ({
        id: refund.id,
        reference: refund.reference,
        amount: refund.amount.toFixed(2),
        method: refund.method,
        payoutAccountId: refund.payoutAccountId ?? null,
        payoutAccountSnapshot: refund.payoutAccountSnapshot
          ? receivingAccountSnapshotSchema.parse(refund.payoutAccountSnapshot)
          : null,
        externalReference: refund.externalReference,
        reason: refund.reason,
        settlementId: refund.settlementId ?? null,
        hasEvidence: !!refund.evidence,
        refundedAt: refund.refundedAt.toISOString(),
        recordedBy: refund.recordedBy,
        voidedAt: refund.voidedAt?.toISOString() ?? null,
        voidReason: refund.voidReason,
        voidedBy: refund.voidedBy,
        createdAt: refund.createdAt.toISOString(),
      })),
      createdAt: payment.createdAt.toISOString(),
    };
  }

  async refundEvidence(id: string) {
    const evidence = await this.prisma.paymentEvidence.findUnique({
      where: { refundId: id },
    });
    if (!evidence) throw new NotFoundException('Refund evidence not found');
    const expiresAt = new Date(Date.now() + 300000);
    return {
      url: this.media!.createAuthenticatedImageUrl(
        evidence.publicId,
        evidence.format,
        Math.floor(+expiresAt / 1000),
      ),
      expiresAt: expiresAt.toISOString(),
    };
  }

  async paymentEvidence(id: string) {
    const evidence = await this.prisma.paymentEvidence.findUnique({
      where: { paymentId: id },
    });
    if (!evidence) throw new NotFoundException('Payment evidence not found');
    const expiresAt = new Date(Date.now() + 300000);
    return {
      url: this.media!.createAuthenticatedImageUrl(
        evidence.publicId,
        evidence.format,
        Math.floor(+expiresAt / 1000),
      ),
      expiresAt: expiresAt.toISOString(),
    };
  }

  private fingerprint(reservationId: string, dto: RecordPaymentDto): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          reservationId,
          amount: dto.amount,
          purpose: dto.purpose ?? 'RESERVATION_BALANCE',
          additionalChargeId: dto.additionalChargeId ?? null,
          method: dto.method,
          paymentAccountId: dto.paymentAccountId ?? null,
          externalReference: dto.externalReference ?? null,
          note: dto.note ?? null,
          receivedAt: dto.receivedAt,
        }),
      )
      .digest('hex');
  }

  private bookingChangePaymentFingerprint(
    changeId: string,
    dto: RecordBookingChangePaymentDto,
  ): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          changeId,
          amount: dto.amount,
          method: dto.method,
          paymentAccountId: dto.paymentAccountId ?? null,
          externalReference: dto.externalReference ?? null,
          note: dto.note ?? null,
          receivedAt: dto.receivedAt,
        }),
      )
      .digest('hex');
  }

  private refundFingerprint(
    paymentId: string,
    dto: RecordRefundDto,
    file?: Express.Multer.File,
  ): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          paymentId,
          settlementId: dto.settlementId ?? null,
          evidenceHash: file
            ? createHash('sha256').update(file.buffer).digest('hex')
            : null,
          amount: dto.amount,
          method: dto.method,
          paymentAccountId: dto.paymentAccountId ?? null,
          externalReference: dto.externalReference ?? null,
          reason: dto.reason,
          refundedAt: dto.refundedAt,
        }),
      )
      .digest('hex');
  }

  private generateReference(): string {
    return `PAY-${randomBytes(8).toString('hex').toUpperCase()}`;
  }

  private generateRefundReference(): string {
    return `REF-${randomBytes(8).toString('hex').toUpperCase()}`;
  }

  private async lockReservation(
    transaction: PaymentDatabase,
    reservationId: string,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${reservationId}`}, 0))::text AS lock`,
    );
  }

  private requireReservationId(reservationId: string | null): string {
    if (!reservationId) {
      throw new ConflictException(
        'This payment is not linked to a reservation',
      );
    }
    return reservationId;
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
  }
}
