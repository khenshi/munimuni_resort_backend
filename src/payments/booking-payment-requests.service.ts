import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { MediaService } from '../media/media.service';
import { MediaProviderError, MediaUploadResult } from '../media/media.types';
import { PrismaService } from '../prisma/prisma.service';
import {
  bookingPaymentSnapshotSchema,
  snapshotStayTimes,
} from '../reservations/booking-payment-snapshot';
import { toStaySchedule } from '../reservations/stay-schedule';
import { ReservationsService } from '../reservations/reservations.service';
import {
  BookingPaymentRequestResponseDto,
  LookupBookingPaymentRequestDto,
  SubmitBookingPaymentRequestDto,
} from './dto/booking-payment-requests.dto';

export const bookingPaymentRequestSelect = {
  id: true,
  reference: true,
  status: true,
  rejectionCode: true,
  requiredInitialAmount: true,
  amount: true,
  externalReference: true,
  submittedAt: true,
  reviewedAt: true,
  rejectionReason: true,
  evidence: { select: { publicId: true, format: true } },
  idempotencyFingerprint: true,
  reservation: { select: { bookingReference: true } },
  checkoutHold: {
    select: {
      reference: true,
      status: true,
      bookingSnapshot: true,
      totalAmount: true,
      paymentOption: true,
      downpaymentPercentage: true,
      requiredInitialAmount: true,
      expiresAt: true,
    },
  },
  unitHolds: {
    where: { blocksAvailability: true },
    select: {
      id: true,
      accommodationUnit: {
        select: { id: true, code: true, name: true, accommodationTypeId: true },
      },
    },
  },
} satisfies Prisma.BookingPaymentRequestSelect;
export type RequestRecord = Prisma.BookingPaymentRequestGetPayload<{
  select: typeof bookingPaymentRequestSelect;
}>;

@Injectable()
export class BookingPaymentRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    private readonly reservations: ReservationsService,
    @InjectPinoLogger(BookingPaymentRequestsService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async submit(
    file: Express.Multer.File | undefined,
    dto: SubmitBookingPaymentRequestDto,
    context: SessionContext,
  ): Promise<BookingPaymentRequestResponseDto> {
    if (!file?.buffer?.length)
      throw new BadRequestException('One payment proof file is required');
    const fingerprint = this.fingerprint(dto, file.buffer);
    const existing = await this.prisma.bookingPaymentRequest.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      select: bookingPaymentRequestSelect,
    });
    if (existing) {
      this.resolveExisting(existing, fingerprint);
      return this.toPublicResponse(existing);
    }

    const id = randomUUID();
    const uploaded = await this.uploadProof(file, id);
    let result: { record: RequestRecord; reused: boolean };
    try {
      result = await this.prisma.$transaction(
        async (transaction) => {
          await transaction.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`booking-payment-key:${dto.idempotencyKey}`}, 0))::text AS lock`,
          );
          const concurrent = await transaction.bookingPaymentRequest.findUnique(
            {
              where: { idempotencyKey: dto.idempotencyKey },
              select: bookingPaymentRequestSelect,
            },
          );
          if (concurrent) {
            this.resolveExisting(concurrent, fingerprint);
            return { record: concurrent, reused: true };
          }

          await this.reservations.expireStaleCheckoutHolds(transaction);
          const holdIdentity = await transaction.checkoutHold.findUnique({
            where: { reference: dto.holdReference },
            select: { id: true },
          });
          if (!holdIdentity)
            throw new NotFoundException('Checkout hold not found');
          await transaction.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout-hold:${holdIdentity.id}`}, 0))::text AS lock`,
          );
          const hold = await transaction.checkoutHold.findUnique({
            where: { reference: dto.holdReference },
            select: {
              id: true,
              status: true,
              bookingSnapshot: true,
              totalAmount: true,
              paymentOption: true,
              downpaymentPercentage: true,
              requiredInitialAmount: true,
              expiresAt: true,
              paymentRequest: { select: { id: true } },
            },
          });
          if (!hold) throw new NotFoundException('Checkout hold not found');
          if (hold.paymentRequest)
            throw new ConflictException(
              'Checkout hold already has a payment request',
            );

          const active =
            hold.status === 'ACTIVE' && hold.expiresAt.getTime() > Date.now();
          const amountMatches = new Prisma.Decimal(dto.amount).equals(
            hold.requiredInitialAmount,
          );
          const rejectionCode = !active
            ? 'PAYMENT_WINDOW_EXPIRED'
            : !amountMatches
              ? 'AMOUNT_MISMATCH'
              : null;
          const status = rejectionCode ? 'REJECTED' : 'PENDING_REVIEW';
          const request = await transaction.bookingPaymentRequest.create({
            data: {
              id,
              reference: `PAYREQ-${randomBytes(8).toString('hex').toUpperCase()}`,
              status,
              checkoutHoldId: hold.id,
              requiredInitialAmount: hold.requiredInitialAmount,
              amount: dto.amount,
              externalReference: dto.externalReference,
              rejectionCode,
              reviewedAt: rejectionCode ? new Date() : null,
              rejectionReason: rejectionCode
                ? rejectionCode === 'PAYMENT_WINDOW_EXPIRED'
                  ? 'Payment proof was submitted after the checkout window expired'
                  : 'Submitted payment amount does not match the required amount'
                : null,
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
              idempotencyFingerprint: fingerprint,
            },
            select: bookingPaymentRequestSelect,
          });
          await transaction.checkoutHold.update({
            where: { id: hold.id },
            data: {
              status: 'CONVERTED',
              convertedAt: new Date(),
              ...(active ? {} : { expiredAt: hold.expiresAt }),
            },
          });
          if (status === 'PENDING_REVIEW') {
            await transaction.reservationUnitAssignment.updateMany({
              where: { checkoutHoldId: hold.id },
              data: { checkoutHoldId: null, bookingPaymentRequestId: id },
            });
          } else {
            await transaction.reservationUnitAssignment.updateMany({
              where: { checkoutHoldId: hold.id, blocksAvailability: true },
              data: { blocksAvailability: false },
            });
            await this.reservations.releaseVoucherForCheckoutHold(
              transaction,
              hold.id,
              rejectionCode === 'PAYMENT_WINDOW_EXPIRED'
                ? 'Payment proof submitted after checkout hold expiry'
                : 'Payment proof rejected because the amount did not match',
            );
          }
          await this.audit.record(
            {
              action: 'booking_payment_request.submitted',
              targetType: 'BOOKING_PAYMENT_REQUEST',
              targetId: id,
              details: {
                checkoutHoldReference: dto.holdReference,
                status,
                rejectionCode,
                inventoryHeld: status === 'PENDING_REVIEW',
              },
              context,
            },
            transaction,
          );
          await this.notifications?.publish(transaction, {
            action: 'booking_payment_request.submitted',
            targetType: 'BOOKING_PAYMENT_REQUEST',
            targetId: id,
            details: {
              checkoutHoldReference: dto.holdReference,
              status,
              rejectionCode,
              inventoryHeld: status === 'PENDING_REVIEW',
            },
          });
          return { record: request, reused: false };
        },
        { timeout: 10_000 },
      );
    } catch (error: unknown) {
      await this.cleanup(uploaded.publicId, id);
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        const winner = await this.prisma.bookingPaymentRequest.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          select: bookingPaymentRequestSelect,
        });
        if (winner) {
          this.resolveExisting(winner, fingerprint);
          return this.toPublicResponse(winner);
        }
      }
      throw error;
    }
    if (result.reused) await this.cleanup(uploaded.publicId, id);
    return this.toPublicResponse(result.record);
  }

  async lookup(
    dto: LookupBookingPaymentRequestDto,
  ): Promise<BookingPaymentRequestResponseDto> {
    const record = await this.prisma.bookingPaymentRequest.findFirst({
      where: { reference: dto.reference },
      select: bookingPaymentRequestSelect,
    });
    if (!record) throw new NotFoundException('Payment request not found');
    return this.toPublicResponse(record);
  }

  toPublicResponse(record: RequestRecord): BookingPaymentRequestResponseDto {
    const snapshot = bookingPaymentSnapshotSchema.parse(
      record.checkoutHold.bookingSnapshot,
    );
    if (!record.evidence)
      throw new ConflictException('Booking payment evidence is missing');
    const proofExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
    return {
      reference: record.reference,
      status: record.status,
      rejectionCode: record.rejectionCode,
      inventoryHeld: record.status === 'PENDING_REVIEW',
      quotedTotalAmount: record.checkoutHold.totalAmount.toFixed(2),
      totalAmount: record.checkoutHold.totalAmount.toFixed(2),
      paymentOption: record.checkoutHold.paymentOption,
      downpaymentPercentage: record.checkoutHold.downpaymentPercentage,
      requiredInitialAmount: record.requiredInitialAmount.toFixed(2),
      amount: record.amount.toFixed(2),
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
      submittedAt: record.submittedAt.toISOString(),
      reviewedAt: record.reviewedAt?.toISOString() ?? null,
      rejectionReason: record.rejectionReason,
      bookingReference: record.reservation?.bookingReference ?? null,
      proof: {
        url: this.proofUrl(
          record.evidence.publicId,
          record.evidence.format,
          Math.floor(proofExpiresAt.getTime() / 1000),
        ),
        expiresAt: proofExpiresAt.toISOString(),
      },
    };
  }

  private resolveExisting(record: RequestRecord, fingerprint: string): void {
    if (record.idempotencyFingerprint !== fingerprint)
      throw new ConflictException(
        'Idempotency key was already used for a different payment submission',
      );
  }

  private fingerprint(
    dto: SubmitBookingPaymentRequestDto,
    buffer: Buffer,
  ): string {
    return createHash('sha256')
      .update(
        JSON.stringify([
          dto.holdReference,
          dto.amount,
          dto.externalReference,
          createHash('sha256').update(buffer).digest('hex'),
        ]),
      )
      .digest('hex');
  }

  private async uploadProof(
    file: Express.Multer.File,
    id: string,
  ): Promise<MediaUploadResult> {
    try {
      return await this.media.uploadAuthenticatedImage({
        file,
        target: { resourceType: 'booking-payment-proofs', resourceId: id },
      });
    } catch (error: unknown) {
      if (error instanceof MediaProviderError)
        throw new BadGatewayException('Private media storage upload failed');
      throw error;
    }
  }

  private proofUrl(
    publicId: string,
    format: string,
    expiresAt: number,
  ): string {
    try {
      return this.media.createAuthenticatedImageUrl(
        publicId,
        format,
        expiresAt,
      );
    } catch (error: unknown) {
      if (error instanceof MediaProviderError)
        throw new BadGatewayException('Private media access failed');
      throw error;
    }
  }

  private async cleanup(publicId: string, requestId: string): Promise<void> {
    try {
      await this.media.deleteAuthenticatedImage(publicId);
    } catch {
      this.logger.error(
        { requestId },
        'Failed to clean up unpersisted booking payment proof',
      );
    }
  }
}
