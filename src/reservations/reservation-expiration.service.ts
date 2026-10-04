import { bookingFinancialSelect } from '../payments/payment-summary';
import { NotificationPublisherService } from '../notifications/notification-publisher.service';
import { Optional, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { ReservationStatus } from '../generated/prisma/enums';
import { calculatePaymentSummary } from '../payments/payment-summary';
import { PrismaService } from '../prisma/prisma.service';

const expirationSelect = {
  id: true,
  status: true,
  paymentDeadline: true,
  requiredDepositAmount: true,
  ...bookingFinancialSelect,
  totalAmount: true,
  payments: {
    select: {
      amount: true,
      voidedAt: true,
      refunds: { select: { amount: true, voidedAt: true } },
    },
  },
  paymentSubmissions: {
    where: { status: 'PENDING' as const },
    select: { id: true },
    take: 1,
  },
} satisfies Prisma.ReservationSelect;

@Injectable()
export class ReservationExpirationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationPublisherService,
  ) {}

  async expireDue(): Promise<void> {
    const due = await this.prisma.reservation.findMany({
      where: {
        status: ReservationStatus.PENDING,
        paymentDeadline: { lte: new Date() },
        paymentSubmissions: { none: { status: 'PENDING' } },
      },
      select: { id: true },
      orderBy: { paymentDeadline: 'asc' },
    });
    for (const { id } of due) await this.expireOne(id);
  }

  async expireOne(id: string): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation:${id}`}, 0))::text AS lock`,
      );
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation-payments:${id}`}, 0))::text AS lock`,
      );
      const reservation = await transaction.reservation.findUnique({
        where: { id },
        select: expirationSelect,
      });
      if (
        !reservation ||
        reservation.status !== ReservationStatus.PENDING ||
        !reservation.paymentDeadline ||
        reservation.paymentDeadline > new Date() ||
        reservation.paymentSubmissions.length > 0 ||
        calculatePaymentSummary(
          reservation,
        ).availablePaidAmount.greaterThanOrEqualTo(
          reservation.requiredDepositAmount,
        )
      ) {
        return false;
      }
      const expiredAt = new Date();
      await transaction.reservation.update({
        where: { id },
        data: { status: ReservationStatus.EXPIRED, expiredAt },
      });
      await transaction.reservationUnitAssignment.updateMany({
        where: {
          reservationRequirement: { reservationId: id },
          blocksAvailability: true,
        },
        data: { blocksAvailability: false },
      });
      await this.audit.record(
        {
          action: 'reservation.expired',
          targetType: 'RESERVATION',
          targetId: id,
          details: {
            paymentDeadline: reservation.paymentDeadline.toISOString(),
            requiredDepositAmount: reservation.requiredDepositAmount.toFixed(2),
          },
        },
        transaction,
      );
      await this.notifications?.publish(transaction, {
        action: 'reservation.expired',
        targetType: 'RESERVATION',
        targetId: id,
        details: {
          paymentDeadline: reservation.paymentDeadline.toISOString(),
          requiredDepositAmount: reservation.requiredDepositAmount.toFixed(2),
        },
      });
      return true;
    });
  }
}
