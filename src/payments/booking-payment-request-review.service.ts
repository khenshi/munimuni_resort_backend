import { PaymentAccountsService } from '../settings/payment-accounts.service';
import {
  ApproveOnlinePaymentDto,
  receivingAccountSnapshotSchema,
} from '../settings/dto/payment-accounts.dto';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  ConflictException,
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  bookingPaymentSnapshotSchema,
  BookingPaymentSnapshot,
} from '../reservations/booking-payment-snapshot';
import { ReservationsService } from '../reservations/reservations.service';
import { ReplaceReservationAssignmentsDto } from '../reservations/dto/reservations.dto';
import { randomBytes } from 'node:crypto';
import {
  bookingPaymentRequestSelect,
  BookingPaymentRequestsService,
} from './booking-payment-requests.service';
import {
  ListBookingPaymentRequestsQueryDto,
  RejectBookingPaymentRequestDto,
  StaffBookingPaymentRequestListResponseDto,
  StaffBookingPaymentRequestResponseDto,
} from './dto/booking-payment-requests.dto';

const reviewSelect = {
  ...bookingPaymentRequestSelect,
  id: true,
  externalReference: true,
  reservationId: true,
  paymentId: true,
  payment: {
    select: { receivingAccountId: true, receivingAccountSnapshot: true },
  },
  checkoutHold: {
    select: {
      id: true,
      reference: true,
      status: true,
      expiresAt: true,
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
    },
  },
  reviewedBy: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
  unitHolds: {
    where: { blocksAvailability: true },
    select: {
      id: true,
      accommodationUnit: {
        select: { id: true, code: true, name: true, accommodationTypeId: true },
      },
    },
    orderBy: { accommodationUnit: { code: 'asc' as const } },
  },
} satisfies Prisma.BookingPaymentRequestSelect;
export type ReviewRecord = Prisma.BookingPaymentRequestGetPayload<{
  select: typeof reviewSelect;
}>;

@Injectable()
export class BookingPaymentRequestReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly reservations: ReservationsService,
    private readonly requests: BookingPaymentRequestsService,
    private readonly accounts: PaymentAccountsService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async findAll(
    query: ListBookingPaymentRequestsQueryDto,
  ): Promise<StaffBookingPaymentRequestListResponseDto> {
    const where = { status: query.status };
    const [records, total] = await this.prisma.$transaction([
      this.prisma.bookingPaymentRequest.findMany({
        where,
        select: reviewSelect,
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.bookingPaymentRequest.count({ where }),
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

  async findOne(id: string): Promise<StaffBookingPaymentRequestResponseDto> {
    const record = await this.prisma.bookingPaymentRequest.findUnique({
      where: { id },
      select: reviewSelect,
    });
    if (!record) throw new NotFoundException('Payment request not found');
    return this.toResponse(record);
  }

  async approve(
    actor: AccessTokenPayload,
    id: string,
    dto: ApproveOnlinePaymentDto,
    context: SessionContext,
  ): Promise<StaffBookingPaymentRequestResponseDto> {
    await this.prisma.$transaction(
      async (transaction) => {
        const request = await this.lockRequest(transaction, id);
        if (request.status === 'APPROVED') {
          if (
            request.payment?.receivingAccountId &&
            request.payment.receivingAccountId !== dto.paymentAccountId
          )
            throw new ConflictException(
              'Approved payment classification cannot be changed',
            );
          return;
        }
        if (request.status !== 'PENDING_REVIEW' || request.rejectionCode) {
          throw new ConflictException(
            'Only a pending request with a valid inventory hold can be approved',
          );
        }
        if (!request.evidence)
          throw new ConflictException('Booking payment evidence is missing');
        const snapshot = this.validateSnapshot(request);
        const requiredInitialAmount = request.requiredInitialAmount;
        if (!request.amount.equals(requiredInitialAmount)) {
          throw new ConflictException(
            'The required initial booking payment must be verified',
          );
        }
        const classification = await this.accounts.resolveForApproval(
          transaction,
          dto.paymentAccountId,
        );
        const reservation = await this.reservations.createFromReviewedPayment(
          transaction,
          id,
          snapshot,
          actor,
          context,
          request.checkoutHold.id,
        );
        const payment = await transaction.payment.create({
          data: {
            reference: `PAY-${randomBytes(8).toString('hex').toUpperCase()}`,
            reservationId: reservation.id,
            amount: requiredInitialAmount,
            purpose: 'RESERVATION_INITIAL',
            ...classification,
            externalReference: request.externalReference,
            note: 'Approved customer checkout proof',
            receivedAt: request.submittedAt,
            recordedByUserId: actor.sub,
          },
          select: { id: true },
        });
        await transaction.paymentEvidence.update({
          where: { bookingPaymentRequestId: id },
          data: { paymentId: payment.id },
        });
        await transaction.bookingPaymentRequest.update({
          where: { id },
          data: {
            status: 'APPROVED',
            reviewedAt: new Date(),
            reviewedByUserId: actor.sub,
            reservationId: reservation.id,
            paymentId: payment.id,
          },
        });
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'RESERVATION_CREATED',
          targetType: 'RESERVATION',
          targetId: reservation.id,
          details: {
            paymentRequestId: id,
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
            action: 'payment.recorded',
            targetType: 'PAYMENT',
            targetId: payment.id,
            details: {
              reservationId: reservation.id,
              paymentRequestId: id,
              amount: requiredInitialAmount.toFixed(2),
              method: classification.method,
              receivingAccountId: classification.receivingAccountId,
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
            reservationId: reservation.id,
            paymentRequestId: id,
            amount: requiredInitialAmount.toFixed(2),
            method: classification.method,
            receivingAccountId: classification.receivingAccountId,
          },
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'booking_payment_request.approved',
            targetType: 'BOOKING_PAYMENT_REQUEST',
            targetId: id,
            details: { reservationId: reservation.id, paymentId: payment.id },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'booking_payment_request.approved',
          targetType: 'BOOKING_PAYMENT_REQUEST',
          targetId: id,
          details: { reservationId: reservation.id, paymentId: payment.id },
        });
      },
      { timeout: 10_000 },
    );
    // A signing/read failure after commit is retryable without another payment.
    return this.findOne(id);
  }

  async reject(
    actor: AccessTokenPayload,
    id: string,
    dto: RejectBookingPaymentRequestDto,
    context: SessionContext,
  ): Promise<StaffBookingPaymentRequestResponseDto> {
    await this.prisma.$transaction(
      async (transaction) => {
        const request = await this.lockRequest(transaction, id);
        if (
          request.status === 'REJECTED' &&
          request.rejectionReason === dto.reason
        )
          return;
        if (request.status !== 'PENDING_REVIEW') {
          throw new ConflictException('Payment request was already reviewed');
        }
        const snapshot = this.validateSnapshot(request);
        await this.reservations.releasePaymentRequestHolds(
          transaction,
          id,
          snapshot,
        );
        await transaction.bookingPaymentRequest.update({
          where: { id },
          data: {
            status: 'REJECTED',
            rejectionCode: 'PAYMENT_PROOF_INVALID',
            reviewedAt: new Date(),
            reviewedByUserId: actor.sub,
            rejectionReason: dto.reason,
          },
        });
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'booking_payment_request.rejected',
            targetType: 'BOOKING_PAYMENT_REQUEST',
            targetId: id,
            details: {
              rejectionCode: 'PAYMENT_PROOF_INVALID',
              reasonProvided: true,
              inventoryReleased: request.status === 'PENDING_REVIEW',
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'booking_payment_request.rejected',
          targetType: 'BOOKING_PAYMENT_REQUEST',
          targetId: id,
          details: {
            rejectionCode: 'PAYMENT_PROOF_INVALID',
            reasonProvided: true,
            inventoryReleased: request.status === 'PENDING_REVIEW',
          },
        });
      },
      { timeout: 10_000 },
    );
    return this.findOne(id);
  }

  async replaceAssignments(
    actor: AccessTokenPayload,
    id: string,
    dto: ReplaceReservationAssignmentsDto,
    context: SessionContext,
  ): Promise<StaffBookingPaymentRequestResponseDto> {
    await this.prisma.$transaction(
      async (transaction) => {
        const request = await this.lockRequest(transaction, id);
        if (request.status !== 'PENDING_REVIEW' || request.rejectionCode) {
          throw new ConflictException(
            'Only a pending request with a valid inventory hold can be reassigned',
          );
        }
        const snapshot = this.validateSnapshot(request);
        const change = await this.reservations.replacePaymentRequestAssignments(
          transaction,
          id,
          snapshot,
          dto,
        );
        await this.audit.record(
          {
            actorUserId: actor.sub,
            action: 'booking_payment_request.units_reassigned',
            targetType: 'BOOKING_PAYMENT_REQUEST',
            targetId: id,
            details: {
              beforeUnitIds: change.beforeUnitIds,
              afterUnitIds: change.afterUnitIds,
            },
            context,
          },
          transaction,
        );
        await this.notifications?.publish(transaction, {
          actorUserId: actor.sub,
          action: 'booking_payment_request.units_reassigned',
          targetType: 'BOOKING_PAYMENT_REQUEST',
          targetId: id,
          details: {
            beforeUnitIds: change.beforeUnitIds,
            afterUnitIds: change.afterUnitIds,
          },
        });
      },
      { timeout: 10_000 },
    );
    return this.findOne(id);
  }

  private async lockRequest(
    transaction: Prisma.TransactionClient,
    id: string,
  ): Promise<ReviewRecord> {
    await this.reservations.expireStaleCheckoutHolds(transaction);
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`booking-payment-request:${id}`}, 0))::text AS lock`,
    );
    const record = await transaction.bookingPaymentRequest.findUnique({
      where: { id },
      select: reviewSelect,
    });
    if (!record) throw new NotFoundException('Payment request not found');
    return record;
  }

  private validateSnapshot(record: ReviewRecord): BookingPaymentSnapshot {
    const snapshot = bookingPaymentSnapshotSchema.parse(
      record.checkoutHold.bookingSnapshot,
    );
    if (
      snapshot.package.id !== record.checkoutHold.packageId ||
      snapshot.package.type !== record.checkoutHold.packageType ||
      snapshot.stay.startDate !==
        record.checkoutHold.startDate.toISOString().slice(0, 10) ||
      snapshot.stay.endDate !==
        record.checkoutHold.endDate.toISOString().slice(0, 10) ||
      snapshot.stay.guestCount !== record.checkoutHold.guestCount ||
      snapshot.contact.email !== record.checkoutHold.contactEmail ||
      snapshot.pricing.totalAmount !==
        record.checkoutHold.totalAmount.toFixed(2)
    )
      throw new ConflictException(
        'Saved checkout details do not match the payment request',
      );
    return snapshot;
  }

  private toResponse(
    record: ReviewRecord,
  ): StaffBookingPaymentRequestResponseDto {
    return {
      ...this.requests.toPublicResponse(record),
      id: record.id,
      externalReference: record.externalReference,
      reservationId: record.reservationId,
      paymentId: record.paymentId,
      receivingAccountId: record.payment?.receivingAccountId ?? null,
      receivingAccountSnapshot: record.payment?.receivingAccountSnapshot
        ? receivingAccountSnapshotSchema.parse(
            record.payment.receivingAccountSnapshot,
          )
        : null,
      reviewedBy: record.reviewedBy,
      heldUnits: record.unitHolds.map((hold) => hold.accommodationUnit),
    };
  }
}
