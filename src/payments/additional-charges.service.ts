import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import {
  BadRequestException,
  ConflictException,
  Optional,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { ReservationStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdditionalChargeListResponseDto,
  AdditionalChargeResponseDto,
  CreateAdditionalChargeDto,
  DeclineAdditionalChargeDto,
} from './dto/additional-charges.dto';

const recordedBySelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
} satisfies Prisma.UserSelect;

const chargeSelect = {
  id: true,
  reservationId: true,
  bookingExtraId: true,
  name: true,
  description: true,
  quantity: true,
  unitPrice: true,
  subtotal: true,
  createdAt: true,
  recordedBy: { select: recordedBySelect },
} satisfies Prisma.ReservationAdditionalChargeSelect;

type ChargeRecord = Prisma.ReservationAdditionalChargeGetPayload<{
  select: typeof chargeSelect;
}>;

@Injectable()
export class AdditionalChargesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async list(reservationId: string): Promise<AdditionalChargeListResponseDto> {
    const rows = await this.prisma.reservationAdditionalCharge.findMany({
      where: { reservationId },
      select: chargeSelect,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return { data: rows.map((row) => this.toResponse(row)) };
  }

  async add(
    actor: AccessTokenPayload,
    reservationId: string,
    dto: CreateAdditionalChargeDto,
    context: SessionContext,
  ): Promise<AdditionalChargeResponseDto> {
    const fingerprint = this.fingerprint(reservationId, dto);
    return this.prisma.$transaction(async (transaction) => {
      await this.lockReservation(transaction, reservationId);
      const reservation = await transaction.reservation.findUnique({
        where: { id: reservationId },
        select: { id: true, status: true },
      });
      if (!reservation) throw new NotFoundException('Reservation not found');
      if (
        reservation.status !== ReservationStatus.CONFIRMED &&
        reservation.status !== ReservationStatus.CHECKED_IN
      ) {
        throw new BadRequestException(
          'Additional charges can only be added to an active reservation',
        );
      }
      if (dto.bookingExtraId) {
        const extra = await transaction.bookingExtra.findUnique({
          where: { id: dto.bookingExtraId },
          select: { id: true },
        });
        if (!extra) throw new NotFoundException('Booking extra not found');
      }
      if (dto.idempotencyKey) {
        const existing =
          await transaction.reservationAdditionalCharge.findUnique({
            where: { idempotencyKey: dto.idempotencyKey },
            select: chargeSelect,
          });
        if (existing) {
          const current =
            await transaction.reservationAdditionalCharge.findUnique({
              where: { id: existing.id },
              select: { idempotencyFingerprint: true },
            });
          if (current?.idempotencyFingerprint !== fingerprint)
            throw new ConflictException(
              'Idempotency key was reused with different details',
            );
          return this.toResponse(existing);
        }
      }
      const unitPrice = new Prisma.Decimal(dto.unitPrice);
      const charge = await transaction.reservationAdditionalCharge.create({
        data: {
          id: randomUUID(),
          reservationId,
          bookingExtraId: dto.bookingExtraId ?? null,
          name: dto.name,
          description: dto.description ?? null,
          quantity: dto.quantity,
          unitPrice,
          subtotal: unitPrice.mul(dto.quantity).toDecimalPlaces(2),
          recordedByUserId: actor.sub,
          idempotencyKey: dto.idempotencyKey ?? null,
          idempotencyFingerprint: dto.idempotencyKey ? fingerprint : null,
        },
        select: chargeSelect,
      });
      await this.audit.record(
        {
          actorUserId: actor.sub,
          action: 'reservation.additional_charge_added',
          targetType: 'RESERVATION_ADDITIONAL_CHARGE',
          targetId: charge.id,
          details: {
            reservationId,
            chargeId: charge.id,
            idempotencyKey: dto.idempotencyKey ?? null,
            fingerprint,
            subtotal: charge.subtotal.toFixed(2),
          },
          context,
        },
        transaction,
      );
      await this.notifications?.publish(transaction, {
        actorUserId: actor.sub,
        action: 'reservation.additional_charge_added',
        targetType: 'RESERVATION_ADDITIONAL_CHARGE',
        targetId: charge.id,
        details: {
          reservationId,
          chargeId: charge.id,
          idempotencyKey: dto.idempotencyKey ?? null,
          fingerprint,
          subtotal: charge.subtotal.toFixed(2),
        },
      });
      return this.toResponse(charge);
    });
  }

  async decline(
    actor: AccessTokenPayload,
    reservationId: string,
    dto: DeclineAdditionalChargeDto,
    context: SessionContext,
  ): Promise<{ declined: true }> {
    const reservation = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      select: { id: true, status: true },
    });
    if (!reservation) throw new NotFoundException('Reservation not found');
    await this.audit.record({
      actorUserId: actor.sub,
      action: 'reservation.additional_charge_declined',
      targetType: 'RESERVATION',
      targetId: reservationId,
      details: {
        name: dto.name,
        description: dto.description ?? null,
        reason: dto.reason,
      },
      context,
    });
    return { declined: true };
  }

  private toResponse(row: ChargeRecord): AdditionalChargeResponseDto {
    return {
      id: row.id,
      reservationId: row.reservationId,
      bookingExtraId: row.bookingExtraId,
      name: row.name,
      description: row.description,
      quantity: row.quantity,
      unitPrice: row.unitPrice.toFixed(2),
      subtotal: row.subtotal.toFixed(2),
      createdAt: row.createdAt.toISOString(),
      recordedBy: row.recordedBy,
    };
  }

  private fingerprint(reservationId: string, dto: CreateAdditionalChargeDto) {
    return createHash('sha256')
      .update(JSON.stringify({ reservationId, ...dto }))
      .digest('hex');
  }

  private async lockReservation(
    transaction: Prisma.TransactionClient,
    reservationId: string,
  ) {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${reservationId}`}, 0))::text AS lock`,
    );
  }
}
