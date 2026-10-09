import { PaymentAccountsService } from '../settings/payment-accounts.service';
import {
  ApproveOnlinePaymentDto,
  receivingAccountSnapshotSchema,
} from '../settings/dto/payment-accounts.dto';
import { bookingFinancialSelect } from './payment-summary';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadRequestException,
  ConflictException,
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { ReservationStatus } from '../generated/prisma/enums';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationConfirmationService } from '../reservations/reservation-confirmation.service';
import { calculatePaymentSummary } from './payment-summary';
import {
  ListPaymentSubmissionsQueryDto,
  RejectPaymentSubmissionDto,
  StaffPaymentSubmissionListResponseDto,
  StaffPaymentSubmissionResponseDto,
} from './dto/payment-submissions.dto';

const staffSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
} satisfies Prisma.UserSelect;

const reviewSelect = {
  id: true,
  reservationId: true,
  amount: true,
  purpose: true,
  method: true,
  externalReference: true,
  evidence: { select: { publicId: true, format: true } },
  status: true,
  submittedAt: true,
  reviewedAt: true,
  rejectionReason: true,
  paymentId: true,
  payment: {
    select: { receivingAccountId: true, receivingAccountSnapshot: true },
  },
  reviewedBy: { select: staffSelect },
  reservation: {
    select: {
      id: true,
      bookingReference: true,
      contactFirstName: true,
      contactLastName: true,
      contactEmail: true,
      ...bookingFinancialSelect,
      totalAmount: true,
      requiredDepositAmount: true,
      paymentDeadline: true,
    },
  },
} satisfies Prisma.PaymentSubmissionSelect;

const lockedSubmissionSelect = {
  id: true,
  reservationId: true,
  amount: true,
  purpose: true,
  method: true,
  externalReference: true,
  evidence: { select: { id: true } },
  status: true,
  submittedAt: true,
  paymentId: true,
  payment: {
    select: { receivingAccountId: true, receivingAccountSnapshot: true },
  },
  reservation: {
    select: {
      status: true,
      ...bookingFinancialSelect,
      totalAmount: true,
      payments: {
        select: {
          amount: true,
          voidedAt: true,
          refunds: { select: { amount: true, voidedAt: true } },
        },
      },
    },
  },
} satisfies Prisma.PaymentSubmissionSelect;

type ReviewRecord = Prisma.PaymentSubmissionGetPayload<{
  select: typeof reviewSelect;
}>;

@Injectable()
export class PaymentSubmissionReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    private readonly confirmation: ReservationConfirmationService,
    private readonly accounts: PaymentAccountsService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async findAll(
    query: ListPaymentSubmissionsQueryDto,
  ): Promise<StaffPaymentSubmissionListResponseDto> {
    const where = { status: query.status };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.paymentSubmission.findMany({
        where,
        select: reviewSelect,
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.paymentSubmission.count({ where }),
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

  async findOne(id: string): Promise<StaffPaymentSubmissionResponseDto> {
    const record = await this.prisma.paymentSubmission.findUnique({
      where: { id },
      select: reviewSelect,
    });
    if (!record) throw new NotFoundException('Payment submission not found');
    return this.toResponse(record);
  }

  async approve(
    actor: AccessTokenPayload,
    id: string,
    dto: ApproveOnlinePaymentDto,
    context: SessionContext,
  ): Promise<StaffPaymentSubmissionResponseDto> {
    await this.prisma.$transaction(
      async (transaction) => {
        const owner = await transaction.paymentSubmission.findUnique({
          where: { id },
          select: { reservationId: true },
        });
        if (!owner) throw new NotFoundException('Payment submission not found');
        await this.lockReservation(transaction, owner.reservationId);

        const submission = await transaction.paymentSubmission.findUnique({
          where: { id },
          select: lockedSubmissionSelect,
        });
        if (!submission)
          throw new NotFoundException('Payment submission not found');
        if (submission.status === 'APPROVED') {
          if (
            submission.payment?.receivingAccountId &&
            submission.payment.receivingAccountId !== dto.paymentAccountId
          )
            throw new ConflictException(
              'Approved payment classification cannot be changed',
            );
          return;
        }
        this.assertPending(submission.status);
        if (!submission.evidence)
          throw new ConflictException('Payment submission evidence is missing');
        if (
          submission.reservation.status !== ReservationStatus.PENDING &&
          submission.reservation.status !== ReservationStatus.CONFIRMED
        ) {
          throw new BadRequestException(
            'This reservation cannot receive an approved payment',
          );
        }

        const balanceDue = calculatePaymentSummary(
          submission.reservation,
        ).balanceDue;
        if (
          submission.purpose === 'RESERVATION_BALANCE' &&
          submission.method !== 'CASH' &&
          !submission.amount.equals(balanceDue)
        ) {
          throw new ConflictException(
            'Online balance payment proof must settle the entire outstanding balance',
          );
        }
        if (submission.amount.greaterThan(balanceDue)) {
          throw new ConflictException(
            'Submitted amount exceeds the current reservation balance',
          );
        }

        const classification = await this.accounts.resolveForApproval(
          transaction,
          dto.paymentAccountId,
        );
        const payment = await transaction.payment.create({
          data: {
            reference: this.generateReference(),
            reservationId: submission.reservationId,
            amount: submission.amount,
            purpose: submission.purpose,
            ...classification,
            externalReference: submission.externalReference,
            note: 'Approved customer payment proof',
            receivedAt: submission.submittedAt,
            recordedByUserId: actor.sub,
          },
          select: { id: true, reference: true },
        });
        await transaction.paymentEvidence.update({
          where: { paymentSubmissionId: id },
          data: { paymentId: payment.id },
        });
        const reviewedAt = new Date();
        await transaction.paymentSubmission.update({
          where: { id },
          data: {
            status: 'APPROVED',
            method: classification.method,
            reviewedAt,
            reviewedByUserId: actor.sub,
            paymentId: payment.id,
          },
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'payment_submission.approved',
            targetType: 'PAYMENT_SUBMISSION',
            targetId: id,
            details: {
              reservationId: submission.reservationId,
              paymentId: payment.id,
              paymentReference: payment.reference,
              receivingAccountId: classification.receivingAccountId,
              method: classification.method,
              amount: submission.amount.toFixed(2),
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'payment_submission.approved',
          targetType: 'PAYMENT_SUBMISSION',
          targetId: id,
          details: {
            reservationId: submission.reservationId,
            paymentId: payment.id,
            paymentReference: payment.reference,
            amount: submission.amount.toFixed(2),
          },
        });
        await this.confirmation.evaluate(
          transaction,
          submission.reservationId,
          actor,
          context,
        );
      },
      { timeout: 10_000 },
    );
    return this.findOne(id);
  }

  async reject(
    actor: AccessTokenPayload,
    id: string,
    dto: RejectPaymentSubmissionDto,
    context: SessionContext,
  ): Promise<StaffPaymentSubmissionResponseDto> {
    await this.prisma.$transaction(
      async (transaction) => {
        const owner = await transaction.paymentSubmission.findUnique({
          where: { id },
          select: { reservationId: true },
        });
        if (!owner) throw new NotFoundException('Payment submission not found');
        await this.lockReservation(transaction, owner.reservationId);
        const submission = await transaction.paymentSubmission.findUnique({
          where: { id },
          select: { status: true, reservationId: true },
        });
        if (!submission)
          throw new NotFoundException('Payment submission not found');
        this.assertPending(submission.status);

        await transaction.paymentSubmission.update({
          where: { id },
          data: {
            status: 'REJECTED',
            reviewedAt: new Date(),
            reviewedByUserId: actor.sub,
            rejectionReason: dto.reason,
          },
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'payment_submission.rejected',
            targetType: 'PAYMENT_SUBMISSION',
            targetId: id,
            details: {
              reservationId: submission.reservationId,
              reasonProvided: true,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'payment_submission.rejected',
          targetType: 'PAYMENT_SUBMISSION',
          targetId: id,
          details: {
            reservationId: submission.reservationId,
            reasonProvided: true,
          },
        });
      },
      { timeout: 10_000 },
    );
    return this.findOne(id);
  }

  private assertPending(status: string): void {
    if (status !== 'PENDING') {
      throw new ConflictException('Payment submission was already reviewed');
    }
  }

  private toResponse(record: ReviewRecord): StaffPaymentSubmissionResponseDto {
    if (!record.evidence)
      throw new ConflictException('Payment submission evidence is missing');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    return {
      id: record.id,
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
      reservation: {
        id: record.reservation.id,
        bookingReference: record.reservation.bookingReference,
        contactName:
          `${record.reservation.contactFirstName} ${record.reservation.contactLastName}`.trim(),
        contactEmail: record.reservation.contactEmail,
        totalAmount: record.reservation.totalAmount.toFixed(2),
        requiredDepositAmount:
          record.reservation.requiredDepositAmount.toFixed(2),
        paymentDeadline:
          record.reservation.paymentDeadline?.toISOString() ?? null,
      },
      reviewedBy: record.reviewedBy,
      paymentId: record.paymentId,
      receivingAccountId: record.payment?.receivingAccountId ?? null,
      receivingAccountSnapshot: record.payment?.receivingAccountSnapshot
        ? receivingAccountSnapshotSchema.parse(
            record.payment.receivingAccountSnapshot,
          )
        : null,
    };
  }

  private generateReference(): string {
    return `PAY-${randomBytes(8).toString('hex').toUpperCase()}`;
  }

  private lockReservation(
    transaction: Prisma.TransactionClient,
    reservationId: string,
  ): Promise<unknown> {
    return transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${reservationId}`}, 0))::text AS lock`,
    );
  }
}
