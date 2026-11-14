import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RevenueService, revenueRange } from './revenue.service';
import {
  RevenueQueryDto,
  RevenueTrendsQueryDto,
  RevenueTransactionsQueryDto,
  SalesQueryDto,
} from './dto/revenue.dto';

describe('Revenue reporting', () => {
  const tx = {
    equipmentRentalPayment: { count: jest.fn() },
    $queryRaw: jest.fn(),
  };
  const prisma = { $transaction: jest.fn() };
  const service = new RevenueService(prisma as unknown as PrismaService);
  beforeEach(() => {
    jest.resetAllMocks();
    tx.equipmentRentalPayment.count.mockResolvedValue(0);
    prisma.$transaction.mockImplementation((fn: (db: typeof tx) => unknown) =>
      fn(tx),
    );
  });
  it('converts inclusive Manila days into half-open UTC boundaries', () => {
    const r = revenueRange({ from: '2026-12-31', to: '2027-01-01' });
    expect(r.start.toISOString()).toBe('2026-12-30T16:00:00.000Z');
    expect(r.end.toISOString()).toBe('2027-01-01T16:00:00.000Z');
    expect(revenueRange({}, new Date('2026-09-30T16:00:00Z')).from).toBe(
      '2026-10-01',
    );
  });
  it.each([
    { from: '2026-01-01' },
    { from: '2026-02-30', to: '2026-03-01' },
    { from: '2026-01-02', to: '2026-01-01' },
    { from: '2026-01-01', to: '2027-01-02' },
    { method: 'INVALID' },
    { source: 'STAFF' },
  ])('rejects invalid filters %j', (input) => {
    expect(RevenueQueryDto.schema.safeParse(input).success).toBe(false);
  });
  it('reconciles exact decimal totals and independent cumulative scope', async () => {
    tx.$queryRaw
      .mockResolvedValueOnce([
        {
          source: 'BOOKING',
          method: 'CASH',
          moneyReceived: '0.10',
          refundsPaid: '0.30',
          paymentCount: 1,
          refundCount: 1,
        },
        {
          source: 'EQUIPMENT_RENTAL',
          method: 'CASH',
          moneyReceived: '0.20',
          refundsPaid: '0',
          paymentCount: 1,
          refundCount: 0,
        },
      ])
      .mockResolvedValueOnce([{ net: '9000.20' }])
      .mockResolvedValueOnce([{ amount: '500.00' }]);
    const result = await service.summary(RevenueQueryDto.schema.parse({}));
    expect(result.totals).toEqual({
      moneyReceived: '0.30',
      refundsPaid: '0.30',
      netRevenue: '0.00',
      paymentCount: 2,
      refundCount: 1,
    });
    expect(result.bySource[0].netRevenue).toBe('-0.20');
    expect(result.byMethod[0].netRevenue).toBe('0.00');
    expect(result.cumulative.netCollectedToDate).toBe('9000.20');
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  });
  it('zero fills partial months and year boundaries', async () => {
    tx.$queryRaw.mockResolvedValue([]);
    const result = await service.trends(
      RevenueTrendsQueryDto.schema.parse({
        from: '2026-12-31',
        to: '2027-01-02',
        groupBy: 'MONTH',
      }),
    );
    expect(result.data.map((r) => [r.bucket, r.netRevenue])).toEqual([
      ['2026-12', '0.00'],
      ['2027-01', '0.00'],
    ]);
  });
  it('preserves voided original amounts and dates without including them in totals', async () => {
    tx.$queryRaw.mockResolvedValueOnce([{ total: 1 }]).mockResolvedValueOnce([
      {
        id: 'a',
        reference: 'P',
        direction: 'IN',
        amount: '100',
        movementAt: new Date('2026-10-01T00:00:00Z'),
        voidedAt: new Date('2026-10-02T00:00:00Z'),
        externalReference: 'BANK-VOIDED-1',
        hasEvidence: true,
      },
    ]);
    const result = await service.transactions(
      RevenueTransactionsQueryDto.schema.parse({}),
    );
    expect(result.data[0]).toMatchObject({
      amount: '100.00',
      status: 'VOIDED',
      includedInTotals: false,
      movementAt: '2026-10-01T00:00:00.000Z',
      externalReference: 'BANK-VOIDED-1',
      hasEvidence: true,
    });
    expect(result.pagination.total).toBe(1);
  });
  it('refuses to silently omit unlinked rental history', async () => {
    tx.equipmentRentalPayment.count.mockResolvedValue(1);
    await expect(
      service.summary(RevenueQueryDto.schema.parse({})),
    ).rejects.toThrow('backfill is incomplete');
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('reports gross booking sales and voucher discounts separately', async () => {
    tx.$queryRaw
      .mockResolvedValueOnce([
        {
          bookingGross: '120.00',
          discounts: '20.00',
          booking: '100.00',
          rental: '30.00',
          count: 1,
          legacy: 0,
        },
      ])
      .mockResolvedValueOnce([{ amount: '0.00', count: 0 }]);
    const result = await service.sales(SalesQueryDto.schema.parse({}));
    expect(result).toMatchObject({
      bookingGrossSales: '120.00',
      bookingDiscounts: '20.00',
      bookingSales: '100.00',
      rentalSales: '30.00',
      completedSales: '130.00',
    });
  });
});
