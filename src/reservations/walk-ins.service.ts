import { NotificationPublisherService } from '../notifications/notification-publisher.service';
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
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { MediaService } from '../media/media.service';
import { ImageFileValidator } from '../media/image-file.validator';
import { MediaProviderError, MediaUploadResult } from '../media/media.types';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentAccountsService } from '../settings/payment-accounts.service';
import { assertExternalReference } from '../common/payment-methods';
import { CreateWalkInDto, WalkInEvidenceResponseDto } from './dto/walk-ins.dto';
import { ReservationsService } from './reservations.service';
import { ReservationManagementService } from './reservation-management.service';
import { ReservationConfirmationService } from './reservation-confirmation.service';

const replaySelect = {
  reservationId: true,
  idempotencyFingerprint: true,
  evidence: { select: { publicId: true } },
  reservation: { select: { bookingType: true } },
} satisfies Prisma.PaymentSelect;

@Injectable()
export class WalkInsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reservations: ReservationsService,
    private readonly management: ReservationManagementService,
    private readonly confirmation: ReservationConfirmationService,
    private readonly media: MediaService,
    private readonly validator: ImageFileValidator,
    private readonly audit: AuditService,
    private readonly accounts: PaymentAccountsService,
    @InjectPinoLogger(WalkInsService.name) private readonly logger: PinoLogger,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async create(
    actor: AccessTokenPayload,
    dto: CreateWalkInDto,
    file: Express.Multer.File | undefined,
    context: SessionContext,
  ) {
    assertExternalReference(dto.method, dto.externalReference);
    if (file) {
      if (dto.method === 'CASH')
        throw new BadRequestException(
          'Screenshots are only supported for online payments',
        );
      this.validator.validate(file);
    }
    const fingerprint = this.fingerprint(dto, file);
    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      select: replaySelect,
    });
    if (existing)
      return this.management.findOne(this.resolve(existing, fingerprint));
    this.assertToday(dto.startDate);
    let uploaded: MediaUploadResult | undefined;
    const paymentId = randomUUID();
    if (file) {
      try {
        uploaded = await this.media.uploadAuthenticatedImage({
          file,
          target: {
            resourceType: 'walk-in-payment-evidence',
            resourceId: paymentId,
          },
        });
      } catch (error) {
        if (error instanceof MediaProviderError)
          throw new BadGatewayException('Private media storage upload failed');
        throw error;
      }
    }
    let result: { id: string; reused: boolean };
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`payment-key:${dto.idempotencyKey}`}, 0))::text AS lock`,
          );
          const concurrent = await tx.payment.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            select: replaySelect,
          });
          if (concurrent)
            return { id: this.resolve(concurrent, fingerprint), reused: true };
          this.assertToday(dto.startDate);
          const { snapshot, available } =
            await this.reservations.preparePaymentRequest(
              tx,
              { ...dto, paymentOption: 'FULL' },
              undefined,
              { voucherAudience: 'STAFF' },
            );
          if (!available)
            throw new ConflictException('Walk-in inventory is unavailable');
          const total = new Prisma.Decimal(snapshot.pricing.totalAmount);
          if (
            total.lessThanOrEqualTo(0) ||
            !total.equals(dto.quotedTotalAmount)
          )
            throw new ConflictException(
              'Booking price changed; refresh the quote',
            );
          if (!total.equals(dto.amount))
            throw new ConflictException('Walk-ins require exact full payment');
          const classification = await this.accounts.resolveForPayment(
            tx,
            dto.method,
            dto.paymentAccountId,
          );
          const reservation = await this.reservations.createSnapshotReservation(
            tx,
            snapshot,
            'WALK_IN',
            context,
          );
          await tx.payment.create({
            data: {
              id: paymentId,
              reference: `PAY-${randomBytes(8).toString('hex').toUpperCase()}`,
              reservationId: reservation.id,
              amount: total,
              purpose: 'RESERVATION_INITIAL',
              method: dto.method,
              ...(classification.receivingAccountId ? classification : {}),
              externalReference: dto.externalReference ?? null,
              receivedAt: new Date(),
              recordedByUserId: actor.sub,
              idempotencyKey: dto.idempotencyKey,
              idempotencyFingerprint: fingerprint,
              evidence: uploaded
                ? {
                    create: {
                      providerAssetId: uploaded.providerAssetId,
                      publicId: uploaded.publicId,
                      format: uploaded.format,
                      mimeType: uploaded.mimeType,
                      width: uploaded.width,
                      height: uploaded.height,
                      sizeBytes: uploaded.sizeBytes,
                    },
                  }
                : undefined,
            },
          });
          const outcome = await this.confirmation.evaluate(
            tx,
            reservation.id,
            actor,
            context,
          );
          if (outcome.state !== 'CONFIRMED')
            throw new ConflictException(
              'Walk-in accommodation units are unavailable',
            );
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'RESERVATION_CREATED',
              targetType: 'RESERVATION',
              targetId: reservation.id,
              details: {
                bookingType: 'WALK_IN',
                paymentId,
                totalAmount: total.toFixed(2),
                status: 'CONFIRMED',
              },
              context,
            },
            tx,
          );
          await this.notifications?.publish(tx, {
            actorUserId: actor.sub,
            action: 'RESERVATION_CREATED',
            targetType: 'RESERVATION',
            targetId: reservation.id,
            details: {
              bookingType: 'WALK_IN',
              paymentId,
              totalAmount: total.toFixed(2),
              status: 'CONFIRMED',
            },
          });
          await this.audit.record(
            {
              actorUserId: actor.sub,
              action: 'payment.recorded',
              targetType: 'PAYMENT',
              targetId: paymentId,
              details: {
                reservationId: reservation.id,
                amount: total.toFixed(2),
                method: dto.method,
                evidenceAttached: Boolean(uploaded),
              },
              context,
            },
            tx,
          );
          await this.notifications?.publish(tx, {
            actorUserId: actor.sub,
            action: 'payment.recorded',
            targetType: 'PAYMENT',
            targetId: paymentId,
            details: {
              reservationId: reservation.id,
              amount: total.toFixed(2),
              method: dto.method,
              evidenceAttached: Boolean(uploaded),
            },
          });
          return { id: reservation.id, reused: false };
        },
        { timeout: 10_000 },
      );
    } catch (error) {
      let winner: Prisma.PaymentGetPayload<{
        select: typeof replaySelect;
      }> | null;
      try {
        winner = await this.prisma.payment.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          select: replaySelect,
        });
      } catch {
        this.logger.error(
          { paymentId },
          'Unable to reconcile failed walk-in submission; evidence retained for recovery',
        );
        throw error;
      }
      if (uploaded && winner?.evidence?.publicId !== uploaded.publicId)
        await this.cleanup(uploaded.publicId, paymentId);
      if (winner)
        return this.management.findOne(this.resolve(winner, fingerprint));
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2004'
      )
        throw new ConflictException('Walk-in inventory is unavailable');
      throw error;
    }
    if (result.reused && uploaded)
      await this.cleanup(uploaded.publicId, paymentId);
    return this.management.findOne(result.id);
  }

  async evidence(id: string): Promise<WalkInEvidenceResponseDto> {
    const reservation = await this.prisma.reservation.findUnique({
      where: { id },
      select: {
        bookingType: true,
        payments: {
          where: { purpose: 'RESERVATION_INITIAL' },
          select: { evidence: { select: { publicId: true, format: true } } },
        },
      },
    });
    if (!reservation || reservation.bookingType !== 'WALK_IN')
      throw new NotFoundException('Walk-in booking not found');
    const evidence = reservation.payments.find(
      (payment) => payment.evidence,
    )?.evidence;
    if (!evidence) return { evidence: null };
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    try {
      return {
        evidence: {
          url: this.media.createAuthenticatedImageUrl(
            evidence.publicId,
            evidence.format,
            Math.floor(expiresAt.getTime() / 1000),
          ),
          expiresAt: expiresAt.toISOString(),
        },
      };
    } catch (error) {
      if (error instanceof MediaProviderError)
        throw new BadGatewayException('Private media access failed');
      throw error;
    }
  }

  private assertToday(startDate: string) {
    const today = new Date(Date.now() + 8 * 60 * 60_000)
      .toISOString()
      .slice(0, 10);
    if (startDate !== today)
      throw new BadRequestException(
        'Walk-in bookings must start today in Asia/Manila',
      );
  }

  private fingerprint(dto: CreateWalkInDto, file?: Express.Multer.File) {
    return createHash('sha256')
      .update(
        JSON.stringify([
          dto.packageId,
          dto.startDate,
          dto.endDate ?? null,
          dto.guestCount,
          dto.firstName,
          dto.lastName,
          dto.email ?? null,
          dto.phone,
          dto.specialRequests ?? null,
          dto.selectedExtras,
          dto.voucherCode ?? null,
          dto.quotedTotalAmount,
          dto.amount,
          dto.method,
          dto.paymentAccountId ?? null,
          dto.externalReference ?? null,
        ]),
      )
      .update(file?.buffer ?? Buffer.alloc(0))
      .digest('hex');
  }

  private resolve(
    record: Prisma.PaymentGetPayload<{ select: typeof replaySelect }>,
    fingerprint: string,
  ) {
    if (
      record.idempotencyFingerprint !== fingerprint ||
      !record.reservationId ||
      record.reservation?.bookingType !== 'WALK_IN'
    )
      throw new ConflictException(
        'Idempotency key was already used for a different submission',
      );
    return record.reservationId;
  }

  private async cleanup(publicId: string, paymentId: string) {
    try {
      await this.media.deleteAuthenticatedImage(publicId);
    } catch {
      this.logger.error(
        { paymentId },
        'Failed to clean up unpersisted walk-in payment evidence',
      );
    }
  }
}
