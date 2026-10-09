import { PaymentMethod } from '../generated/prisma/enums';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  blockingUnitAssignmentsWhere,
  findOverdueOccupiedUnits,
} from '../reservations/unit-occupancy';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Optional,
  Injectable,
  NotFoundException,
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
  BookingPaymentSnapshot,
  snapshotStayTimes,
} from '../reservations/booking-payment-snapshot';
import { toStaySchedule } from '../reservations/stay-schedule';
import { ReservationsService } from '../reservations/reservations.service';
import { ReservationExpirationService } from '../reservations/reservation-expiration.service';
import {
  BookingPaymentRequestResponseDto,
  LookupBookingPaymentRequestDto,
  SubmitBookingPaymentRequestDto,
} from './dto/booking-payment-requests.dto';

export const bookingPaymentRequestSelect = {
  reference: true,
  status: true,
  conflict: true,
  bookingSnapshot: true,
  quotedTotalAmount: true,
  totalAmount: true,
  paymentOption: true,
  downpaymentPercentage: true,
  requiredInitialAmount: true,
  amount: true,
  method: true,
  submittedAt: true,
  reviewedAt: true,
  rejectionReason: true,
  evidence: { select: { publicId: true, format: true } },
  idempotencyFingerprint: true,
  reservation: { select: { bookingReference: true } },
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
    private readonly expiration: ReservationExpirationService,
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
    const fingerprints = [
      fingerprint,
      ...Object.values(PaymentMethod).map((method) =>
        this.fingerprint(dto, file.buffer, method),
      ),
    ];
    const existing = await this.prisma.bookingPaymentRequest.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      select: bookingPaymentRequestSelect,
    });
    if (existing)
      return this.toPublicResponse(
        this.resolveExisting(existing, fingerprints),
      );

    // Upload/validation happens before transaction locks, never as evidence of
    // verified money. The private asset is cleaned up if persistence fails.
    const id = randomUUID();
    const uploaded = await this.uploadProof(file, id);
    let result: { record: RequestRecord; reused: boolean };
    try {
      await this.expiration.expireDue();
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
          if (concurrent)
            return {
              record: this.resolveExisting(concurrent, fingerprints),
              reused: true,
            };

          const { snapshot, available } =
            await this.reservations.preparePaymentRequest(transaction, dto);
          const total = snapshot.pricing.totalAmount;
          const paymentOption = dto.paymentOption ?? 'FULL';
          const downpaymentPercentage =
            snapshot.policy.downpaymentPercentage ?? 50;
          const requiredInitialAmount =
            paymentOption === 'FULL'
              ? new Prisma.Decimal(total)
              : new Prisma.Decimal(total)
                  .mul(downpaymentPercentage)
                  .div(100)
                  .toDecimalPlaces(2);
          if (new Prisma.Decimal(total).lessThanOrEqualTo(0)) {
            throw new ConflictException(
              'Package pricing must have a positive booking total',
            );
          }
          let conflict:
            | 'PRICE_CHANGED'
            | 'AMOUNT_MISMATCH'
            | 'INVENTORY_UNAVAILABLE'
            | null =
            dto.quotedTotalAmount !== total
              ? 'PRICE_CHANGED'
              : new Prisma.Decimal(dto.amount).equals(requiredInitialAmount)
                ? !available
                  ? 'INVENTORY_UNAVAILABLE'
                  : null
                : 'AMOUNT_MISMATCH';
          const units = conflict
            ? []
            : await this.selectUnits(transaction, snapshot);
          if (!conflict && units === null) conflict = 'INVENTORY_UNAVAILABLE';
          const record = await transaction.bookingPaymentRequest.create({
            data: {
              id,
              reference: `PAYREQ-${randomBytes(8).toString('hex').toUpperCase()}`,
              status: conflict ? 'REQUIRES_RECONCILIATION' : 'PENDING_REVIEW',
              conflict,
              packageId: snapshot.package.id,
              packageType: snapshot.package.type,
              startDate: new Date(`${snapshot.stay.startDate}T00:00:00.000Z`),
              endDate: new Date(`${snapshot.stay.endDate}T00:00:00.000Z`),
              guestCount: snapshot.stay.guestCount,
              contactEmail: dto.email,
              bookingSnapshot: snapshot,
              quotedTotalAmount: dto.quotedTotalAmount,
              totalAmount: total,
              paymentOption,
              downpaymentPercentage,
              requiredInitialAmount,
              amount: dto.amount,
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
              idempotencyFingerprint: fingerprint,
              unitHolds:
                !conflict && units?.length
                  ? {
                      create: units.map((accommodationUnitId) => ({
                        accommodationUnitId,
                        startDate: new Date(
                          `${snapshot.stay.startDate}T00:00:00.000Z`,
                        ),
                        endDate: new Date(
                          `${snapshot.stay.endDate}T00:00:00.000Z`,
                        ),
                        blocksAvailability: true,
                      })),
                    }
                  : undefined,
            },
            select: bookingPaymentRequestSelect,
          });
          await this.audit.record(
            {
              action: 'booking_payment_request.submitted',
              targetType: 'BOOKING_PAYMENT_REQUEST',
              targetId: id,
              details: {
                packageId: snapshot.package.id,
                status: record.status,
                conflict,
                inventoryHeld: !conflict,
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
              packageId: snapshot.package.id,
              status: record.status,
              conflict,
              inventoryHeld: !conflict,
            },
          });
          return { record, reused: false };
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
        if (winner)
          return this.toPublicResponse(
            this.resolveExisting(winner, fingerprints),
          );
      }
      throw error;
    }
    if (result.reused) await this.cleanup(uploaded.publicId, id);
    // Signing failure must not delete proof that has already been committed.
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

  private async selectUnits(
    transaction: Prisma.TransactionClient,
    snapshot: BookingPaymentSnapshot,
  ): Promise<string[] | null> {
    const requirements = snapshot.package.accommodationRequirements;
    if (!requirements.length) return [];
    let candidates = await transaction.accommodationUnit.findMany({
      where: {
        status: 'ACTIVE',
        accommodationTypeId: {
          in: requirements.map((item) => item.accommodationTypeId),
        },
      },
      select: { id: true, accommodationTypeId: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    for (const unitId of candidates.map((item) => item.id).sort()) {
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accommodation-unit:${unitId}`}, 0))::text AS lock`,
      );
    }
    candidates = await transaction.accommodationUnit.findMany({
      where: {
        id: { in: candidates.map((item) => item.id) },
        status: 'ACTIVE',
      },
      select: { id: true, accommodationTypeId: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    const overlaps = await transaction.reservationUnitAssignment.findMany({
      where: blockingUnitAssignmentsWhere(
        candidates.map((item) => item.id),
        new Date(snapshot.stay.startDate + 'T00:00:00.000Z'),
        new Date(snapshot.stay.endDate + 'T00:00:00.000Z'),
      ),
      select: { accommodationUnitId: true },
    });
    const unavailable = new Set(
      overlaps.map((item) => item.accommodationUnitId),
    );
    const overdue = await findOverdueOccupiedUnits(
      transaction,
      requirements.map((item) => item.accommodationTypeId),
    );
    overdue.forEach((row) => unavailable.add(row.accommodationUnitId));
    const selected: string[] = [];
    for (const requirement of requirements) {
      const available = candidates.filter(
        (item) =>
          item.accommodationTypeId === requirement.accommodationTypeId &&
          !unavailable.has(item.id),
      );
      if (available.length < requirement.quantity) return null;
      const ids = available
        .slice(0, requirement.quantity)
        .map((item) => item.id);
      ids.forEach((unitId) => unavailable.add(unitId));
      selected.push(...ids);
    }
    return selected;
  }

  private resolveExisting(
    record: RequestRecord,
    fingerprints: string[],
  ): RequestRecord {
    if (!fingerprints.includes(record.idempotencyFingerprint))
      throw new ConflictException(
        'Idempotency key was already used for a different checkout submission',
      );
    return record;
  }

  private fingerprint(
    dto: SubmitBookingPaymentRequestDto,
    buffer: Buffer,
    method: PaymentMethod | null = null,
  ): string {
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
          dto.quotedTotalAmount,
          dto.paymentOption ?? 'FULL',
          dto.amount,
          method,
          dto.externalReference ?? null,
          createHash('sha256').update(buffer).digest('hex'),
        ]),
      )
      .digest('hex');
  }

  toPublicResponse(record: RequestRecord): BookingPaymentRequestResponseDto {
    const snapshot = bookingPaymentSnapshotSchema.parse(record.bookingSnapshot);
    const paymentOption = record.paymentOption ?? 'FULL';
    const downpaymentPercentage = record.downpaymentPercentage ?? 50;
    const requiredInitialAmount =
      record.requiredInitialAmount ??
      (record.paymentOption === 'DOWNPAYMENT'
        ? record.amount
        : record.totalAmount);
    const booking = {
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
    };
    if (!record.evidence)
      throw new ConflictException('Booking payment evidence is missing');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    return {
      reference: record.reference,
      status: record.status,
      conflict: record.conflict,
      inventoryHeld: record.status === 'PENDING_REVIEW',
      quotedTotalAmount: record.quotedTotalAmount.toFixed(2),
      totalAmount: record.totalAmount.toFixed(2),
      paymentOption,
      downpaymentPercentage,
      requiredInitialAmount: requiredInitialAmount.toFixed(2),
      amount: record.amount.toFixed(2),
      method: record.method,
      booking,
      submittedAt: record.submittedAt.toISOString(),
      reviewedAt: record.reviewedAt?.toISOString() ?? null,
      rejectionReason: record.rejectionReason,
      bookingReference: record.reservation?.bookingReference ?? null,
      proof: {
        url: this.proofUrl(
          record.evidence.publicId,
          record.evidence.format,
          Math.floor(expiresAt.getTime() / 1000),
        ),
        expiresAt: expiresAt.toISOString(),
      },
    };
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
