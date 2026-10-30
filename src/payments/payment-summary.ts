import { Prisma } from '../generated/prisma/client';

export const paymentSummaryPaymentsSelect = {
  amount: true,
  voidedAt: true,
  refunds: { select: { amount: true, voidedAt: true } },
} satisfies Prisma.PaymentSelect;

export type PaymentState = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'REFUNDED';

export interface PaymentLedgerSnapshot {
  totalAmount: Prisma.Decimal;
  financialAdjustments?: Array<{ amount: Prisma.Decimal }>;
  settlements?: Array<{
    agreedAmount: Prisma.Decimal;
    refunds: Array<{ amount: Prisma.Decimal; voidedAt: Date | null }>;
  }>;
  additionalCharges?: Array<{ subtotal: Prisma.Decimal }>;
  payments: Array<{
    amount: Prisma.Decimal;
    voidedAt: Date | null;
    refunds: Array<{ amount: Prisma.Decimal; voidedAt: Date | null }>;
  }>;
}

export interface DecimalPaymentSummary {
  availablePaidAmount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  refundedAmount: Prisma.Decimal;
  netPaidAmount: Prisma.Decimal;
  balanceDue: Prisma.Decimal;
  state: PaymentState;
}

export interface PaymentSummaryResponse {
  paidAmount: string;
  refundedAmount: string;
  netPaidAmount: string;
  balanceDue: string;
  state: PaymentState;
}

export function calculatePaymentSummary(
  reservation: PaymentLedgerSnapshot,
): DecimalPaymentSummary {
  const zero = new Prisma.Decimal(0);
  const additionalTotal = (reservation.additionalCharges ?? []).reduce(
    (sum, charge) => sum.add(charge.subtotal),
    zero,
  );
  const adjustments = (reservation.financialAdjustments ?? []).reduce(
    (v, x) => v.add(x.amount),
    zero,
  );
  const payableTotal = reservation.totalAmount
    .add(additionalTotal)
    .add(adjustments);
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
  const owed = (reservation.settlements ?? []).reduce(
    (v, s) =>
      v.add(
        s.agreedAmount.sub(
          s.refunds
            .filter((r) => !r.voidedAt)
            .reduce((a, r) => a.add(r.amount), zero),
        ),
      ),
    zero,
  );
  const rawBalance = payableTotal.sub(netPaidAmount.sub(owed));

  return {
    availablePaidAmount: Prisma.Decimal.max(0, netPaidAmount.sub(owed)),
    paidAmount,
    refundedAmount,
    netPaidAmount,
    balanceDue: rawBalance.greaterThan(zero) ? rawBalance : zero,
    state: paymentState(
      payableTotal,
      paidAmount,
      refundedAmount,
      netPaidAmount.sub(owed),
    ),
  };
}

export function toPaymentSummaryResponse(
  summary: DecimalPaymentSummary,
): PaymentSummaryResponse {
  return {
    paidAmount: summary.paidAmount.toFixed(2),
    refundedAmount: summary.refundedAmount.toFixed(2),
    netPaidAmount: summary.netPaidAmount.toFixed(2),
    balanceDue: summary.balanceDue.toFixed(2),
    state: summary.state,
  };
}

function paymentState(
  total: Prisma.Decimal,
  paid: Prisma.Decimal,
  refunded: Prisma.Decimal,
  netPaid: Prisma.Decimal,
): PaymentState {
  if (netPaid.isZero()) {
    return paid.greaterThan(0) && refunded.greaterThan(0)
      ? 'REFUNDED'
      : 'UNPAID';
  }
  return netPaid.equals(total) ? 'PAID' : 'PARTIALLY_PAID';
}

export const bookingFinancialSelect = {
  additionalCharges: { select: { subtotal: true } },
  financialAdjustments: { select: { amount: true } },
  settlements: {
    select: {
      id: true,
      changeId: true,
      retainedFee: true,
      agreedAmount: true,
      refundTiming: true,
      refundDueAt: true,
      refunds: { select: { id: true, amount: true, voidedAt: true } },
    },
  },
} satisfies Prisma.ReservationSelect;
