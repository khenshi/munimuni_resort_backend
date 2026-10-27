import { Prisma } from '../generated/prisma/client';
import { PackageRateResolver } from './package-rate-resolver';

const pkg = {
  id: 'package',
  name: 'Cabin',
  basePrice: new Prisma.Decimal('100.00'),
};
const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
describe('PackageRateResolver', () => {
  it('loads rules once and resolves fallback, weekday, and date range in precedence order', async () => {
    const db = {
      packagePriceRule: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'weekday',
            packageId: pkg.id,
            unit: 'PER_NIGHT',
            kind: 'WEEKDAY',
            dayOfWeek: 0,
            startDate: null,
            endDate: null,
            amount: new Prisma.Decimal('150'),
            name: 'Sunday',
          },
          {
            id: 'period',
            packageId: pkg.id,
            unit: 'PER_NIGHT',
            kind: 'DATE_RANGE',
            dayOfWeek: null,
            startDate: date('2026-11-01'),
            endDate: date('2026-11-02'),
            amount: new Prisma.Decimal('200'),
            name: 'Period',
          },
        ]),
      },
    };
    const result = await new PackageRateResolver().resolve(db as never, [
      {
        package: pkg,
        unit: 'PER_NIGHT',
        dates: [date('2026-10-31'), date('2026-11-01'), date('2026-11-08')],
        quantity: 1,
      },
    ]);
    expect(result.map((item) => [item.ruleKind, item.subtotal])).toEqual([
      ['BASE', '100.00'],
      ['DATE_RANGE', '200.00'],
      ['WEEKDAY', '150.00'],
    ]);
    expect(db.packagePriceRule.findMany).toHaveBeenCalledTimes(1);
  });
  it('reuses saved rates and recalculates quantity', async () => {
    const db = {
      packagePriceRule: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const saved = [
      {
        date: '2026-11-01',
        sourcePackageId: pkg.id,
        sourcePackageName: 'Old name',
        ruleId: null,
        ruleKind: 'BASE' as const,
        rateName: 'Regular price',
        unit: 'PER_GUEST' as const,
        unitPrice: '75.50',
        quantity: 1,
        subtotal: '75.50',
      },
    ];
    const result = await new PackageRateResolver().resolve(
      db as never,
      [
        {
          package: pkg,
          unit: 'PER_GUEST',
          dates: [date('2026-11-01')],
          quantity: 3,
        },
      ],
      saved,
    );
    expect(result[0]).toMatchObject({
      sourcePackageName: 'Old name',
      unitPrice: '75.50',
      subtotal: '226.50',
    });
  });
});
