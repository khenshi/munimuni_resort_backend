import { Prisma } from '../generated/prisma/client';
import { feeQuoteSchema } from './dto/booking-management.dto';

export function quoteBookingFee(
  kind: string,
  configuredFee: Prisma.Decimal,
  availablePayments: Prisma.Decimal,
  revisedCharges: Prisma.Decimal,
) {
  const zero = new Prisma.Decimal(0);
  const available = Prisma.Decimal.max(zero, availablePayments);
  const refundable = Prisma.Decimal.max(zero, available.sub(revisedCharges));
  const applied =
    kind === 'CANCELLATION'
      ? Prisma.Decimal.min(configuredFee, refundable)
      : configuredFee;
  const payable = revisedCharges.add(kind === 'AMENDMENT' ? applied : zero);
  return feeQuoteSchema.parse({
    version: 1,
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
  });
}
