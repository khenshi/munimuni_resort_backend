import { Prisma } from '../generated/prisma/client';
export function rentalPaymentSummary(record: {
  charges: Array<{ amount: Prisma.Decimal }>;
  payments: Array<{ amount: Prisma.Decimal; voidedAt: Date | null }>;
}) {
  const charged = record.charges.reduce(
    (sum, row) => sum.add(row.amount),
    new Prisma.Decimal(0),
  );
  const paid = record.payments.reduce(
    (sum, row) => (row.voidedAt ? sum : sum.add(row.amount)),
    new Prisma.Decimal(0),
  );
  return {
    chargedAmount: charged.toFixed(2),
    paidAmount: paid.toFixed(2),
    balanceDue: Prisma.Decimal.max(charged.sub(paid), 0).toFixed(2),
  };
}
export async function outstandingRentalBlockers(
  tx: Pick<Prisma.TransactionClient, 'equipmentRental'>,
  reservationId: string,
) {
  const rows = await tx.equipmentRental.findMany({
    where: { reservationId },
    select: {
      status: true,
      quantity: true,
      returnedQuantity: true,
      charges: { select: { amount: true } },
      payments: { select: { amount: true, voidedAt: true } },
    },
  });
  return {
    unreturned: rows.some((row) => row.returnedQuantity < row.quantity),
    unpaid: rows.some((row) => rentalPaymentSummary(row).balanceDue !== '0.00'),
  };
}
