import { PaymentMethod } from '../generated/prisma/enums';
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
import { createHash } from 'node:crypto';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { ReservationStatus } from '../generated/prisma/enums';
import { MediaService } from '../media/media.service';
import { calculatePaymentSummary } from './payment-summary';
import { PrismaService } from '../prisma/prisma.service';
import {
  LookupPaymentSubmissionsDto,
  PaymentSubmissionListResponseDto,
  PaymentSubmissionResponseDto,
  SubmitPaymentProofDto,
  SubmitBookingChangePaymentProofDto,
} from './dto/payment-submissions.dto';

const submissionSelect = {
  id: true,
  reservationId: true,
  bookingChangeId: true,
  amount: true,
  purpose: true,
  method: true,
  externalReference: true,
  evidence: { select: { publicId: true, format: true } },
  status: true,
  submittedAt: true,
  reviewedAt: true,
  rejectionReason: true,
  idempotencyFingerprint: true,
} satisfies Prisma.PaymentSubmissionSelect;

const reservationSelect = {
  id: true,
  status: true,
  ...bookingFinancialSelect,
  totalAmount: true,
  additionalCharges: { select: { subtotal: true } },
  payments: {
    select: {
      amount: true,
      voidedAt: true,
      refunds: { select: { amount: true, voidedAt: true } },
    },
  },
  paymentSubmissions: {
    where: { status: 'PENDING' as const },
    select: { amount: true },
  },
} satisfies Prisma.ReservationSelect;

type SubmissionRecord = Prisma.PaymentSubmissionGetPayload<{
  select: typeof submissionSelect;
}>;

@Injectable()
export class PaymentSubmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    @InjectPinoLogger(PaymentSubmissionsService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly notifications?: NotificationPublisherService,
    @Optional() private readonly bookingChanges?: BookingManagementService,
  ) {}

  async submitForBookingChange(
    file: Express.Multer.File | undefined,
    changeId: string,
    token: string,
    dto: SubmitBookingChangePaymentProofDto,
    context: SessionContext,
  ): Promise<PaymentSubmissionResponseDto> {
    if (!this.bookingChanges)
      throw new ConflictException('Booking change payments are unavailable');
    const fingerprint = this.fingerprint(dto, file);
    const fingerprints = [
      fingerprint,
      ...Object.values(PaymentMethod).map((method) =>
        this.fingerprint(dto, file, method),
      ),
    ];
    const target = await this.prisma.$transaction(async (transaction) => {
      const booking = await this.bookingChanges!.authorize(transaction, token);
      const change = await transaction.bookingChange.findUnique({
        where: { id: changeId },
        select: {
          id: true,
          reservationId: true,
          status: true,
          paymentRequiredAmount: true,
          paymentFullAmount: true,
          paymentDueAt: true,
        },
      });
      if (!change || change.reservationId !== booking.id)
        throw new NotFoundException('Booking change not found');
      if (change.status !== 'AWAITING_PAYMENT')
        throw new ConflictException('Booking change is not awaiting payment');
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
      if (dto.idempotencyKey) {
        const existing = await transaction.paymentSubmission.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          select: submissionSelect,
        });
        if (existing) {
          this.assertExisting(existing, booking.id, fingerprints);
          if (existing.bookingChangeId !== changeId)
            throw new ConflictException('Idempotency key was reused');
          return { bookingId: booking.id, existing };
        }
      }
      return { bookingId: booking.id, existing: null };
    });
    if (target.existing) return this.toResponse(target.existing);
    const uploaded = await this.media.uploadAuthenticatedImage({
      file,
      target: { resourceType: 'payment-proofs', resourceId: target.bookingId },
    });
    let reused = false;
    let created: SubmissionRecord;
    try {
      created = await this.prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${target.bookingId}`}, 0))::text AS lock`,
        );
        const booking = await this.bookingChanges!.authorize(
          transaction,
          token,
        );
        const change = await transaction.bookingChange.findUnique({
          where: { id: changeId },
          select: {
            id: true,
            reservationId: true,
            status: true,
            paymentRequiredAmount: true,
            paymentFullAmount: true,
            paymentDueAt: true,
          },
        });
        if (
          !change ||
          change.reservationId !== booking.id ||
          change.status !== 'AWAITING_PAYMENT'
        )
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
        if (dto.idempotencyKey) {
          const existing = await transaction.paymentSubmission.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            select: submissionSelect,
          });
          if (existing) {
            this.assertExisting(existing, booking.id, fingerprints);
            if (existing.bookingChangeId !== changeId)
              throw new ConflictException('Idempotency key was reused');
            reused = true;
            return existing;
          }
        }
        const submission = await transaction.paymentSubmission.create({
          data: {
            reservationId: booking.id,
            bookingChangeId: changeId,
            amount,
            purpose: 'RESERVATION_BALANCE',
            method: null,
            externalReference: dto.externalReference,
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
            idempotencyKey: dto.idempotencyKey,
            idempotencyFingerprint: dto.idempotencyKey
              ? fingerprint
              : undefined,
          },
          select: submissionSelect,
        });
        await this.audit.record(
          {
            action: 'payment_submission.created',
            targetType: 'PAYMENT_SUBMISSION',
            targetId: submission.id,
            details: {
              reservationId: booking.id,
              bookingChangeId: changeId,
              amount: submission.amount.toFixed(2),
              method: submission.method,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          action: 'payment_submission.created',
          targetType: 'PAYMENT_SUBMISSION',
          targetId: submission.id,
          details: {
            reservationId: booking.id,
            bookingChangeId: changeId,
            amount: submission.amount.toFixed(2),
          },
        });
        return submission;
      });
    } catch (error: unknown) {
      await this.cleanup(uploaded.publicId, target.bookingId);
      if (this.isUniqueConflict(error) && dto.idempotencyKey) {
        const existing = await this.prisma.paymentSubmission.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          select: submissionSelect,
        });
        if (existing)
          return this.resolveExisting(existing, target.bookingId, fingerprints);
      }
      throw error;
    }
    if (reused) await this.cleanup(uploaded.publicId, target.bookingId);
    return this.toResponse(created);
  }

  async submit(
    file: Express.Multer.File | undefined,
    dto: SubmitPaymentProofDto,
    context: SessionContext,
  ): Promise<PaymentSubmissionResponseDto> {
    const reservation = await this.findReservation(dto);
    if (!reservation) throw new NotFoundException('Reservation not found');
    const fingerprint = this.fingerprint(dto, file);
    const fingerprints = [
      fingerprint,
      ...Object.values(PaymentMethod).map((method) =>
        this.fingerprint(dto, file, method),
      ),
    ];
    if (dto.idempotencyKey) {
      const existing = await this.prisma.paymentSubmission.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
        select: submissionSelect,
      });
      if (existing)
        return this.resolveExisting(existing, reservation.id, fingerprints);
    }

    this.assertAcceptingSubmissions(reservation.status);

    const uploaded = await this.media.uploadAuthenticatedImage({
      file,
      target: {
        resourceType: 'payment-proofs',
        resourceId: reservation.id,
      },
    });

    let reused = false;
    let created: SubmissionRecord;
    try {
      created = await this.prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${reservation.id}`}, 0))::text AS lock`,
        );
        if (dto.idempotencyKey) {
          const existing = await transaction.paymentSubmission.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            select: submissionSelect,
          });
          if (existing) {
            this.assertExisting(existing, reservation.id, fingerprints);
            reused = true;
            return existing;
          }
        }
        const current = await transaction.reservation.findUnique({
          where: { id: reservation.id },
          select: reservationSelect,
        });
        if (!current) throw new NotFoundException('Reservation not found');
        this.assertAcceptingSubmissions(current.status);

        const pendingAmount = current.paymentSubmissions.reduce(
          (sum, submission) => sum.add(submission.amount),
          new Prisma.Decimal(0),
        );
        const balanceDue = calculatePaymentSummary(current).balanceDue;
        const amount = new Prisma.Decimal(dto.amount);
        if (!amount.equals(balanceDue)) {
          throw new ConflictException(
            'Online balance payment proof must settle the entire outstanding balance',
          );
        }
        if (pendingAmount.add(amount).greaterThan(balanceDue)) {
          throw new ConflictException(
            'Pending payment submissions exceed the reservation balance',
          );
        }

        const submission = await transaction.paymentSubmission.create({
          data: {
            reservationId: reservation.id,
            amount,
            purpose: 'RESERVATION_BALANCE',
            method: null,
            externalReference: dto.externalReference ?? null,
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
            idempotencyKey: dto.idempotencyKey,
            idempotencyFingerprint: dto.idempotencyKey
              ? fingerprint
              : undefined,
          },
          select: submissionSelect,
        });
        await this.audit.record(
          {
            action: 'payment_submission.created',
            targetType: 'PAYMENT_SUBMISSION',
            targetId: submission.id,
            details: {
              reservationId: reservation.id,
              amount: submission.amount.toFixed(2),
              method: submission.method,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          action: 'payment_submission.created',
          targetType: 'PAYMENT_SUBMISSION',
          targetId: submission.id,
          details: {
            reservationId: reservation.id,
            amount: submission.amount.toFixed(2),
            method: submission.method,
          },
        });
        return submission;
      });
    } catch (error: unknown) {
      await this.cleanup(uploaded.publicId, reservation.id);
      if (this.isUniqueConflict(error) && dto.idempotencyKey) {
        const existing = await this.prisma.paymentSubmission.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          select: submissionSelect,
        });
        if (existing)
          return this.resolveExisting(existing, reservation.id, fingerprints);
      }
      throw error;
    }
    if (reused) await this.cleanup(uploaded.publicId, reservation.id);
    return this.toResponse(created);
  }

  async lookup(
    dto: LookupPaymentSubmissionsDto,
  ): Promise<PaymentSubmissionListResponseDto> {
    const reservation = await this.prisma.reservation.findFirst({
      where: {
        bookingReference: dto.bookingReference,
      },
      select: { id: true },
    });
    if (!reservation) throw new NotFoundException('Reservation not found');
    const submissions = await this.prisma.paymentSubmission.findMany({
      where: { reservationId: reservation.id },
      select: submissionSelect,
      orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    });
    return { submissions: submissions.map((item) => this.toResponse(item)) };
  }

  private findReservation(dto: SubmitPaymentProofDto) {
    return this.prisma.reservation.findFirst({
      where: {
        bookingReference: dto.bookingReference,
        contactEmail: dto.email,
      },
      select: { id: true, status: true },
    });
  }

  private assertAcceptingSubmissions(status: ReservationStatus): void {
    if (status !== ReservationStatus.CONFIRMED) {
      throw new BadRequestException(
        'Only confirmed reservations can receive payment submissions',
      );
    }
  }

  private resolveExisting(
    existing: SubmissionRecord,
    reservationId: string,
    fingerprints: string[],
  ): PaymentSubmissionResponseDto {
    this.assertExisting(existing, reservationId, fingerprints);
    return this.toResponse(existing);
  }

  private assertExisting(
    existing: SubmissionRecord,
    reservationId: string,
    fingerprints: string[],
  ): void {
    if (
      existing.reservationId !== reservationId ||
      !existing.idempotencyFingerprint ||
      !fingerprints.includes(existing.idempotencyFingerprint)
    ) {
      throw new ConflictException(
        'Idempotency key was already used for a different payment submission',
      );
    }
  }

  private fingerprint(
    dto: { amount: string; externalReference?: string | null },
    file: Express.Multer.File | undefined,
    method: PaymentMethod | null = null,
  ): string {
    const proofHash = createHash('sha256')
      .update(file?.buffer ?? Buffer.alloc(0))
      .digest('hex');
    return createHash('sha256')
      .update(
        JSON.stringify({
          amount: dto.amount,
          method,
          externalReference: dto.externalReference ?? null,
          proofHash,
        }),
      )
      .digest('hex');
  }

  private toResponse(record: SubmissionRecord): PaymentSubmissionResponseDto {
    if (!record.evidence)
      throw new ConflictException('Payment submission evidence is missing');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    return {
      id: record.id,
      bookingChangeId: record.bookingChangeId ?? null,
      amount: record.amount.toFixed(2),
      purpose: record.purpose,
      method: record.method,
      externalReference: record.externalReference,
      status: record.status,
      submittedAt: record.submittedAt.toISOString(),
      reviewedAt: record.reviewedAt?.toISOString() ?? null,
      rejectionReason: record.rejectionReason,
      proof: {
        url: this.media.createAuthenticatedImageUrl(
          record.evidence.publicId,
          record.evidence.format,
          Math.floor(expiresAt.getTime() / 1000),
        ),
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  private async cleanup(
    publicId: string,
    reservationId: string,
  ): Promise<void> {
    try {
      await this.media.deleteAuthenticatedImage(publicId);
    } catch (error: unknown) {
      this.logger.error(
        { err: error, reservationId },
        'Failed to clean up payment proof after persistence failure',
      );
    }
  }

  private isUniqueConflict(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
  }
}
