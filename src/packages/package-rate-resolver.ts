import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { PackagePriceUnit } from '../generated/prisma/enums';

export type RateSource = {
  id: string;
  name: string;
  basePrice: Prisma.Decimal;
};
export type PricingEntry = {
  date: string;
  sourcePackageId: string;
  sourcePackageName: string;
  ruleId: string | null;
  ruleKind: 'BASE' | 'DATE_RANGE' | 'WEEKDAY';
  rateName: string;
  unit: PackagePriceUnit;
  chargeType?: 'PACKAGE' | 'ENTRANCE' | 'ADDITIONAL_GUEST';
  unitPrice: string;
  quantity: number;
  subtotal: string;
};

@Injectable()
export class PackageRateResolver {
  async resolve(
    database: Prisma.TransactionClient,
    sources: Array<{
      package: RateSource;
      unit: PackagePriceUnit;
      dates: Date[];
      quantity: number;
      chargeType?: 'PACKAGE' | 'ENTRANCE' | 'ADDITIONAL_GUEST';
    }>,
    saved: PricingEntry[] = [],
  ): Promise<PricingEntry[]> {
    const rules = await database.packagePriceRule.findMany({
      where: {
        packageId: {
          in: [...new Set(sources.map((source) => source.package.id))],
        },
        status: 'ACTIVE',
      },
    });
    return sources.flatMap(
      ({ package: pkg, unit, dates, quantity, chargeType }) =>
        dates.map((date) => {
          const day = date.toISOString().slice(0, 10);
          const prior = saved.find(
            (entry) =>
              entry.date === day &&
              entry.sourcePackageId === pkg.id &&
              entry.unit === unit,
          );
          if (prior)
            return {
              ...prior,
              chargeType: prior.chargeType ?? chargeType,
              quantity,
              subtotal: new Prisma.Decimal(prior.unitPrice)
                .mul(quantity)
                .toFixed(2),
            };
          const matching = rules.filter(
            (rule) =>
              rule.packageId === pkg.id &&
              rule.unit === unit &&
              (!rule.startDate || rule.startDate <= date) &&
              (!rule.endDate || date < rule.endDate) &&
              (rule.kind === 'DATE_RANGE' ||
                rule.dayOfWeek === date.getUTCDay()),
          );
          const rule =
            matching.find((item) => item.kind === 'DATE_RANGE') ??
            matching.find((item) => item.kind === 'WEEKDAY');
          const price = rule?.amount ?? pkg.basePrice;
          return {
            date: day,
            sourcePackageId: pkg.id,
            sourcePackageName: pkg.name,
            ruleId: rule?.id ?? null,
            ruleKind: rule?.kind ?? 'BASE',
            rateName: rule?.name ?? 'Regular price',
            unit,
            chargeType:
              chargeType ?? (unit === 'PER_GUEST' ? 'ENTRANCE' : 'PACKAGE'),
            unitPrice: price.toFixed(2),
            quantity,
            subtotal: price.mul(quantity).toFixed(2),
          };
        }),
    );
  }
}
