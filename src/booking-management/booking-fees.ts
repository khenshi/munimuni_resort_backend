import { Prisma } from '../generated/prisma/client';
import { feeQuoteSchema } from './dto/booking-management.dto';

export function quoteBookingFee(
  kind: string,
  configuredFee: Prisma.Decimal,
  availablePayments: Prisma.Decimal,
  revisedCharges: Prisma.Decimal,
  paymentOption: 'FULL' | 'DOWNPAYMENT' = 'FULL',
  depositPercentage = 100,
) {
  const zero = new Prisma.Decimal(0);
  const available = Prisma.Decimal.max(zero, availablePayments);
  const refundable = Prisma.Decimal.max(zero, available.sub(revisedCharges));
  const applied =
    kind === 'CANCELLATION'
      ? Prisma.Decimal.min(configuredFee, refundable)
      : configuredFee;
  const payable = revisedCharges.add(kind === 'AMENDMENT' ? applied : zero);
  const amendment = kind === 'AMENDMENT';
  const proposedDownpayment = amendment
    ? paymentOption === 'DOWNPAYMENT'
      ? revisedCharges.mul(depositPercentage).div(100).toDecimalPlaces(2)
      : revisedCharges
    : zero;
  const requiredPayment = amendment ? proposedDownpayment.add(applied) : zero;
  const paymentShortfall = Prisma.Decimal.max(
    zero,
    requiredPayment.sub(available),
  );
  const fullPaymentAmount = Prisma.Decimal.max(zero, payable.sub(available));
  const acceptedPaymentAmounts =
    paymentShortfall.isZero() || !amendment
      ? []
      : paymentShortfall.equals(fullPaymentAmount)
        ? [paymentShortfall.toFixed(2)]
        : [paymentShortfall.toFixed(2), fullPaymentAmount.toFixed(2)];
  return feeQuoteSchema.parse({
    version: 2,
    configuredFee: configuredFee.toFixed(2),
    appliedFee: applied.toFixed(2),
    refundableBeforeFee: refundable.toFixed(2),
    revisedCharges: revisedCharges.toFixed(2),
    revisedPayable: payable.toFixed(2),
    netRefund: Prisma.Decimal.max(zero, refundable.sub(applied)).toFixed(2),
    balanceDue:
      kind === 'CANCELLATION'
        ? '0.00'
        : Prisma.Decimal.max(zero, payable.sub(available)).toFixed(2),
    availablePayments: available.toFixed(2),
    paymentOption: amendment ? paymentOption : null,
    depositPercentage: amendment ? depositPercentage : null,
    proposedDownpayment: proposedDownpayment.toFixed(2),
    requiredPayment: requiredPayment.toFixed(2),
    paymentShortfall: paymentShortfall.toFixed(2),
    fullPaymentAmount: fullPaymentAmount.toFixed(2),
    acceptedPaymentAmounts,
  });
}
