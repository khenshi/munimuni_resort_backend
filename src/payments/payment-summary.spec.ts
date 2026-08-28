import { Prisma } from '../generated/prisma/client';
import {
  calculatePaymentSummary,
  toPaymentSummaryResponse,
} from './payment-summary';

describe('payment summary', () => {
  it('derives paid and refunded totals from active ledger entries only', () => {
    const summary = calculatePaymentSummary({
      totalAmount: new Prisma.Decimal('5600.00'),
      payments: [
        {
          amount: new Prisma.Decimal('2000.00'),
          voidedAt: null,
          refunds: [
            {
              amount: new Prisma.Decimal('500.00'),
              voidedAt: null,
            },
            {
              amount: new Prisma.Decimal('100.00'),
              voidedAt: new Date('2026-08-28T03:00:00.000Z'),
            },
          ],
        },
        {
          amount: new Prisma.Decimal('300.00'),
          voidedAt: new Date('2026-08-28T03:00:00.000Z'),
          refunds: [],
        },
      ],
    });

    expect(toPaymentSummaryResponse(summary)).toEqual({
      paidAmount: '2000.00',
      refundedAmount: '500.00',
      netPaidAmount: '1500.00',
      balanceDue: '4100.00',
      state: 'PARTIALLY_PAID',
    });
  });

  it('distinguishes unpaid, paid, and fully refunded reservations', () => {
    const totalAmount = new Prisma.Decimal('1000.00');
    const states = [
      calculatePaymentSummary({ totalAmount, payments: [] }).state,
      calculatePaymentSummary({
        totalAmount,
        payments: [
          {
            amount: new Prisma.Decimal('1000.00'),
            voidedAt: null,
            refunds: [],
          },
        ],
      }).state,
      calculatePaymentSummary({
        totalAmount,
        payments: [
          {
            amount: new Prisma.Decimal('1000.00'),
            voidedAt: null,
            refunds: [
              {
                amount: new Prisma.Decimal('1000.00'),
                voidedAt: null,
              },
            ],
          },
        ],
      }).state,
    ];

    expect(states).toEqual(['UNPAID', 'PAID', 'REFUNDED']);
  });
});
