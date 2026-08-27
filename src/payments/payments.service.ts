import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { AccessTokenPayload, SessionContext } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { ReservationStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import {
  PaymentHistoryResponseDto,
  RecordPaymentDto,
  RecordPaymentResponseDto,
} from './dto/payments.dto';

const staffSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
} satisfies Prisma.UserSelect;

const refundSelect = {
  id: true,
  reference: true,
  amount: true,
  method: true,
  externalReference: true,
  reason: true,
  refundedAt: true,
  recordedBy: { select: staffSelect },
  voidedAt: true,
  voidReason: true,
  voidedBy: { select: staffSelect },
  createdAt: true,
} satisfies Prisma.PaymentRefundSelect;

const paymentSelect = {
  id: true,
  reference: true,
  reservationId: true,
  amount: true,
  method: true,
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
  totalAmount: true,
  status: true,
  payments: {
    select: paymentSelect,
    orderBy: [{ receivedAt: 'asc' as const }, { id: 'asc' as const }],
  },
} satisfies Prisma.ReservationSelect;

type PaymentRecord = Prisma.PaymentGetPayload<{ select: typeof paymentSelect }>;
type FinancialReservation = Prisma.ReservationGetPayload<{
  select: typeof reservationFinancialSelect;
}>;
type PaymentDatabase = Pick<
  Prisma.TransactionClient,
  'reservation' | 'payment' | '$queryRaw' | 'auditLog'
>;

interface DecimalSummary {
  paidAmount: Prisma.Decimal;
  refundedAmount: Prisma.Decimal;
  netPaidAmount: Prisma.Decimal;
  balanceDue: Prisma.Decimal;
  state: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'REFUNDED';
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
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
            reservation.status !== ReservationStatus.PENDING &&
            reservation.status !== ReservationStatus.CONFIRMED
          ) {
            throw new BadRequestException(
              'Rejected or cancelled reservations cannot receive payments',
            );
          }

          const before = this.calculateSummary(reservation);
          const amount = new Prisma.Decimal(dto.amount);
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
              method: dto.method,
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

          return {
            payment: this.toPaymentResponse(payment),
            paymentSummary: this.toSummaryResponse(
              this.calculateSummary({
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
      paymentSummary: this.toSummaryResponse(
        this.calculateSummary(reservation),
      ),
    };
  }

  private findReservation(database: PaymentDatabase, reservationId: string) {
    return database.reservation.findUnique({
      where: { id: reservationId },
      select: reservationFinancialSelect,
    });
  }

  private calculateSummary(reservation: FinancialReservation): DecimalSummary {
    const zero = new Prisma.Decimal(0);
    const paidAmount = reservation.payments.reduce(
      (sum, payment) => (payment.voidedAt ? sum : sum.add(payment.amount)),
      zero,
    );
    const refundedAmount = reservation.payments.reduce(
      (paymentSum, payment) =>
        paymentSum.add(
          payment.refunds.reduce(
            (refundSum, refund) =>
              refund.voidedAt ? refundSum : refundSum.add(refund.amount),
            zero,
          ),
        ),
      zero,
    );
    const netPaidAmount = paidAmount.sub(refundedAmount);
    const rawBalance = reservation.totalAmount.sub(netPaidAmount);
    const balanceDue = rawBalance.greaterThan(zero) ? rawBalance : zero;
    const state = this.paymentState(
      reservation.totalAmount,
      paidAmount,
      refundedAmount,
      netPaidAmount,
    );
    return {
      paidAmount,
      refundedAmount,
      netPaidAmount,
      balanceDue,
      state,
    };
  }

  private paymentState(
    total: Prisma.Decimal,
    paid: Prisma.Decimal,
    refunded: Prisma.Decimal,
    netPaid: Prisma.Decimal,
  ): DecimalSummary['state'] {
    if (netPaid.isZero()) {
      return paid.greaterThan(0) && refunded.greaterThan(0)
        ? 'REFUNDED'
        : 'UNPAID';
    }
    return netPaid.equals(total) ? 'PAID' : 'PARTIALLY_PAID';
  }

  private toHistoryResponse(
    reservation: FinancialReservation,
  ): PaymentHistoryResponseDto {
    return {
      reservation: {
        id: reservation.id,
        bookingReference: reservation.bookingReference,
        totalAmount: reservation.totalAmount.toFixed(2),
      },
      paymentSummary: this.toSummaryResponse(
        this.calculateSummary(reservation),
      ),
      payments: reservation.payments.map((payment) =>
        this.toPaymentResponse(payment),
      ),
    };
  }

  private toSummaryResponse(summary: DecimalSummary) {
    return {
      paidAmount: summary.paidAmount.toFixed(2),
      refundedAmount: summary.refundedAmount.toFixed(2),
      netPaidAmount: summary.netPaidAmount.toFixed(2),
      balanceDue: summary.balanceDue.toFixed(2),
      state: summary.state,
    };
  }

  private toPaymentResponse(payment: PaymentRecord) {
    return {
      id: payment.id,
      reference: payment.reference,
      amount: payment.amount.toFixed(2),
      method: payment.method,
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
        externalReference: refund.externalReference,
        reason: refund.reason,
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

  private fingerprint(reservationId: string, dto: RecordPaymentDto): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          reservationId,
          amount: dto.amount,
          method: dto.method,
          externalReference: dto.externalReference ?? null,
          note: dto.note ?? null,
          receivedAt: dto.receivedAt,
        }),
      )
      .digest('hex');
  }

  private generateReference(): string {
    return `PAY-${randomBytes(8).toString('hex').toUpperCase()}`;
  }

  private async lockReservation(
    transaction: PaymentDatabase,
    reservationId: string,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`reservation-payments:${reservationId}`}, 0))`,
    );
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
