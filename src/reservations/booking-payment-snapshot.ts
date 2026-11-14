import { z } from 'zod';
import { legacyStayTimes, stayTimePolicySchema } from './stay-schedule';

const moneyPattern = /^(?:0|[1-9]\d{0,9})\.\d{2}$/;
const money = z.string().regex(moneyPattern);
export const bookingExtraSnapshotSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  pricingMode: z.enum(['FLAT', 'PER_GUEST', 'PER_NIGHT', 'PER_QUANTITY']),
  unitPrice: money,
  quantity: z.number().int().positive(),
  subtotal: money,
  effect: z.enum(['NONE', 'EARLY_CHECK_IN']),
  earlyCheckInTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
});

export const pricingBreakdownEntrySchema = z
  .object({
    date: z.iso.date(),
    sourcePackageId: z.uuid(),
    sourcePackageName: z.string(),
    ruleId: z.uuid().nullable(),
    ruleKind: z.enum(['BASE', 'DATE_RANGE', 'WEEKDAY']),
    rateName: z.string(),
    unit: z.enum(['PER_PACKAGE', 'PER_NIGHT', 'PER_GUEST']),
    chargeType: z.enum(['PACKAGE', 'ENTRANCE', 'ADDITIONAL_GUEST']).optional(),
    unitPrice: money,
    quantity: z.number().int().positive(),
    subtotal: money,
  })
  .superRefine((entry, ctx) => {
    if (entry.unit !== 'PER_GUEST' && entry.quantity !== 1)
      ctx.addIssue({
        code: 'custom',
        message: 'Package and nightly rates require quantity one',
      });
    if ((entry.ruleKind === 'BASE') !== (entry.ruleId === null))
      ctx.addIssue({ code: 'custom', message: 'Rule source is inconsistent' });
    if (
      moneyPattern.test(entry.unitPrice) &&
      moneyPattern.test(entry.subtotal) &&
      Number.isSafeInteger(entry.quantity) &&
      BigInt(entry.unitPrice.replace('.', '')) * BigInt(entry.quantity) !==
        BigInt(entry.subtotal.replace('.', ''))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Subtotal does not match rate and quantity',
      });
  });
export const pricingBreakdownSchema = z.array(pricingBreakdownEntrySchema);

function chargeTypeOf(
  entry: z.infer<typeof pricingBreakdownEntrySchema>,
): 'PACKAGE' | 'ENTRANCE' | 'ADDITIONAL_GUEST' {
  return (
    entry.chargeType ?? (entry.unit === 'PER_GUEST' ? 'ENTRANCE' : 'PACKAGE')
  );
}

export const voucherSnapshotSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  discountType: z.enum(['PERCENTAGE', 'AMOUNT']),
  value: money,
  applicationBasis: z.enum(['SUBTOTAL', 'PER_NIGHT']),
  chargeScope: z.enum(['PACKAGE_ONLY', 'PACKAGE_AND_EXTRAS']),
  packageType: z.enum(['DAY_TOUR', 'OVERNIGHT']).nullable(),
  packageIds: z.array(z.uuid()),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
});

export const discountAllocationSchema = z.object({
  date: z.iso.date().nullable(),
  type: z.enum(['PACKAGE', 'ENTRANCE', 'EXTRA']).optional(),
  lineId: z.uuid().optional(),
  eligibleAmount: money,
  discountAmount: money,
});

export const voucherEvidenceSchema = voucherSnapshotSchema.extend({
  discountAmount: money,
  discountAllocations: z.array(discountAllocationSchema),
});

const snapshotFields = z.object({
  version: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
  ]),
  schedule: stayTimePolicySchema.optional(),
  package: z.object({
    id: z.uuid(),
    name: z.string(),
    type: z.enum(['DAY_TOUR', 'OVERNIGHT']),
    pricingMode: z.enum(['PER_PERSON', 'FIXED']),
    basePrice: money.nullable(),
    additionalGuestPrice: money.nullable().optional(),
    entrancePricePerGuest: money.nullable(),
    includedGuests: z.number().int().nonnegative().nullable(),
    inclusions: z.array(
      z.object({ text: z.string(), position: z.number().int() }),
    ),
    accommodationRequirements: z.array(
      z.object({
        accommodationTypeId: z.uuid(),
        accommodationTypeName: z.string(),
        maxGuestsPerUnit: z.number().int().positive(),
        quantity: z.number().int().positive(),
      }),
    ),
  }),
  stay: z.object({
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    guestCount: z.number().int().positive(),
    numberOfNights: z.number().int().nonnegative(),
  }),
  contact: z.object({
    firstName: z.string(),
    lastName: z.string(),
    email: z.email().nullable(),
    phone: z.string(),
  }),
  specialRequests: z.string().nullable(),
  extras: z.array(bookingExtraSnapshotSchema).default([]),
  pricing: z.object({
    breakdown: pricingBreakdownSchema.optional(),
    chargedEntranceGuestCount: z.number().int().nonnegative(),
    chargedAdditionalGuestCount: z.number().int().nonnegative().optional(),
    packageSubtotal: money,
    entranceSubtotal: money,
    additionalGuestSubtotal: money.optional(),
    extrasSubtotal: money.default('0.00'),
    voucher: voucherSnapshotSchema.nullable().optional(),
    discountAmount: money.optional(),
    discountAllocations: z.array(discountAllocationSchema).optional(),
    totalAmount: money,
  }),
  policy: z.object({
    fullPaymentRequired: z.boolean(),
    downpaymentPercentage: z.number().int().min(1).max(99).optional(),
    dayTourDailyCapacity: z.number().int().positive(),
  }),
});

export const bookingPaymentSnapshotSchema = snapshotFields.superRefine(
  (snapshot, ctx) => {
    if (snapshot.version === 4) {
      const entries = snapshot.pricing.breakdown;
      if (!entries?.length)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'breakdown'],
          message: 'Version 4 requires a pricing breakdown',
        });
      else if (
        entries.every((entry) => moneyPattern.test(entry.subtotal)) &&
        moneyPattern.test(snapshot.pricing.packageSubtotal) &&
        moneyPattern.test(snapshot.pricing.entranceSubtotal) &&
        entries.reduce(
          (sum, item) => sum + BigInt(item.subtotal.replace('.', '')),
          0n,
        ) !==
          BigInt(snapshot.pricing.packageSubtotal.replace('.', '')) +
            BigInt(snapshot.pricing.entranceSubtotal.replace('.', ''))
      )
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'breakdown'],
          message: 'Breakdown must equal package and entrance subtotals',
        });
    }
    if (snapshot.version === 5) {
      const entries = snapshot.pricing.breakdown;
      const discount = BigInt(
        (snapshot.pricing.discountAmount ?? '0.00').replace('.', ''),
      );
      const gross =
        BigInt(snapshot.pricing.packageSubtotal.replace('.', '')) +
        BigInt(snapshot.pricing.entranceSubtotal.replace('.', '')) +
        BigInt(snapshot.pricing.extrasSubtotal.replace('.', ''));
      if (!entries?.length)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'breakdown'],
          message: 'Version 5 requires a pricing breakdown',
        });
      const packageSubtotal = (entries ?? [])
        .filter((entry) => chargeTypeOf(entry) !== 'ENTRANCE')
        .reduce((sum, entry) => sum + cents(entry.subtotal), 0n);
      const entranceSubtotal = (entries ?? [])
        .filter((entry) => chargeTypeOf(entry) === 'ENTRANCE')
        .reduce((sum, entry) => sum + cents(entry.subtotal), 0n);
      if (
        packageSubtotal !== cents(snapshot.pricing.packageSubtotal) ||
        entranceSubtotal !== cents(snapshot.pricing.entranceSubtotal)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'breakdown'],
          message: 'Breakdown must equal package and entrance subtotals',
        });
      const extrasSubtotal = snapshot.extras.reduce((sum, extra) => {
        if (
          cents(extra.unitPrice) * BigInt(extra.quantity) !==
          cents(extra.subtotal)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['extras'],
            message: 'Extra subtotal does not match unit price and quantity',
          });
        return sum + cents(extra.subtotal);
      }, 0n);
      if (extrasSubtotal !== cents(snapshot.pricing.extrasSubtotal))
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'extrasSubtotal'],
          message: 'Extras must equal the saved extras subtotal',
        });
      if (discount > gross)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'discountAmount'],
          message: 'Discount cannot exceed the gross booking amount',
        });
      if (
        BigInt(snapshot.pricing.totalAmount.replace('.', '')) !==
        gross - discount
      )
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'totalAmount'],
          message: 'Total must equal gross amount less discount',
        });
      const voucher = snapshot.pricing.voucher;
      if (!voucher && discount !== 0n)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'voucher'],
          message: 'A discount requires voucher evidence',
        });
      if (!voucher && (snapshot.pricing.discountAllocations?.length ?? 0) > 0)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'discountAllocations'],
          message: 'Discount allocations require voucher evidence',
        });
      if (voucher)
        validateVoucherEvidence(snapshot, entries ?? [], discount, ctx);
    }
    if (snapshot.version === 6) {
      const entries = snapshot.pricing.breakdown;
      if (!entries?.length)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'breakdown'],
          message: 'Version 6 requires a pricing breakdown',
        });
      if (entries?.some((entry) => entry.chargeType === undefined))
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'breakdown'],
          message: 'Version 6 requires charge type evidence',
        });
      if (snapshot.package.additionalGuestPrice === undefined)
        ctx.addIssue({
          code: 'custom',
          path: ['package', 'additionalGuestPrice'],
          message: 'Version 6 requires additional-guest price evidence',
        });
      if (snapshot.pricing.chargedAdditionalGuestCount === undefined)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'chargedAdditionalGuestCount'],
          message: 'Version 6 requires additional-guest count evidence',
        });
      if (snapshot.pricing.additionalGuestSubtotal === undefined)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'additionalGuestSubtotal'],
          message: 'Version 6 requires additional-guest subtotal evidence',
        });
      const packageSubtotal = (entries ?? [])
        .filter((entry) => chargeTypeOf(entry) !== 'ENTRANCE')
        .reduce((sum, entry) => sum + cents(entry.subtotal), 0n);
      const entranceSubtotal = (entries ?? [])
        .filter((entry) => chargeTypeOf(entry) === 'ENTRANCE')
        .reduce((sum, entry) => sum + cents(entry.subtotal), 0n);
      const additionalGuestSubtotal = (entries ?? [])
        .filter((entry) => chargeTypeOf(entry) === 'ADDITIONAL_GUEST')
        .reduce((sum, entry) => sum + cents(entry.subtotal), 0n);
      if (
        packageSubtotal !== cents(snapshot.pricing.packageSubtotal) ||
        entranceSubtotal !== cents(snapshot.pricing.entranceSubtotal) ||
        additionalGuestSubtotal !==
          cents(snapshot.pricing.additionalGuestSubtotal ?? '0.00')
      )
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'breakdown'],
          message: 'Breakdown must equal the saved pricing subtotals',
        });
      const extrasSubtotal = snapshot.extras.reduce((sum, extra) => {
        if (
          cents(extra.unitPrice) * BigInt(extra.quantity) !==
          cents(extra.subtotal)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['extras'],
            message: 'Extra subtotal does not match unit price and quantity',
          });
        return sum + cents(extra.subtotal);
      }, 0n);
      if (extrasSubtotal !== cents(snapshot.pricing.extrasSubtotal))
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'extrasSubtotal'],
          message: 'Extras must equal the saved extras subtotal',
        });
      const discount = cents(snapshot.pricing.discountAmount ?? '0.00');
      const gross =
        cents(snapshot.pricing.packageSubtotal) +
        cents(snapshot.pricing.entranceSubtotal) +
        cents(snapshot.pricing.extrasSubtotal);
      if (discount > gross)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'discountAmount'],
          message: 'Discount cannot exceed the gross booking amount',
        });
      if (cents(snapshot.pricing.totalAmount) !== gross - discount)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'totalAmount'],
          message: 'Total must equal gross amount less discount',
        });
      const voucher = snapshot.pricing.voucher;
      if (!voucher && discount !== 0n)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'voucher'],
          message: 'A discount requires voucher evidence',
        });
      if (!voucher && (snapshot.pricing.discountAllocations?.length ?? 0) > 0)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'discountAllocations'],
          message: 'Discount allocations require voucher evidence',
        });
      if (voucher)
        validateVoucherEvidence(snapshot, entries ?? [], discount, ctx);
    }
    if (snapshot.version >= 2 && !snapshot.schedule) {
      ctx.addIssue({
        code: 'custom',
        path: ['schedule'],
        message: 'Version 2 requires saved stay times',
      });
    }
    if (
      snapshot.version >= 2 &&
      snapshot.package.type === 'DAY_TOUR' &&
      snapshot.schedule &&
      snapshot.schedule.checkInTime >= snapshot.schedule.checkOutTime
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['schedule'],
        message: 'Day-tour arrival must precede departure',
      });
    }
  },
);

type AllocationType = 'PACKAGE' | 'ENTRANCE' | 'EXTRA';
type ExpectedLine = {
  type: AllocationType;
  lineId: string;
  date: string;
  eligible: bigint;
};

function cents(value: string) {
  return BigInt(value.replace('.', ''));
}

function percentageDiscount(eligible: bigint, value: bigint) {
  const numerator = eligible * value;
  return (numerator + 5000n) / 10000n;
}

function validateVoucherEvidence(
  snapshot: z.infer<typeof snapshotFields>,
  entries: z.infer<typeof pricingBreakdownSchema>,
  discount: bigint,
  ctx: z.RefinementCtx,
) {
  const voucher = snapshot.pricing.voucher;
  if (!voucher) return;
  const allocations = snapshot.pricing.discountAllocations;
  if (snapshot.pricing.discountAmount === undefined || !allocations)
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'discountAllocations'],
      message: 'Voucher evidence must include discount amount and allocations',
    });
  if (voucher.packageType && voucher.packageType !== snapshot.package.type)
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'voucher', 'packageType'],
      message: 'Voucher package type does not match the saved package',
    });
  if (
    voucher.packageIds.length > 0 &&
    !voucher.packageIds.includes(snapshot.package.id)
  )
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'voucher', 'packageIds'],
      message: 'Voucher is not eligible for the saved package',
    });
  if (
    voucher.applicationBasis === 'PER_NIGHT' &&
    snapshot.package.type !== 'OVERNIGHT'
  )
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'voucher', 'applicationBasis'],
      message: 'Per-night vouchers require an overnight package',
    });
  const value = cents(voucher.value);
  if (value <= 0n)
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'voucher', 'value'],
      message: 'Voucher value must be positive',
    });
  if (voucher.discountType === 'PERCENTAGE' && value > 10000n)
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'voucher', 'value'],
      message: 'Voucher percentage cannot exceed 100',
    });

  const inStay = (date: string) =>
    date >= snapshot.stay.startDate && date < snapshot.stay.endDate;
  const lines: ExpectedLine[] = entries.map((entry) => ({
    type: chargeTypeOf(entry) === 'ENTRANCE' ? 'ENTRANCE' : 'PACKAGE',
    lineId: entry.sourcePackageId,
    date: entry.date,
    eligible: cents(entry.subtotal),
  }));
  const chargedDates = Array.from(
    {
      length:
        snapshot.package.type === 'OVERNIGHT'
          ? snapshot.stay.numberOfNights
          : 1,
    },
    (_, index) => addDays(snapshot.stay.startDate, index),
  );
  if (snapshot.package.type === 'OVERNIGHT' && snapshot.stay.numberOfNights < 1)
    ctx.addIssue({
      code: 'custom',
      path: ['stay', 'numberOfNights'],
      message: 'Overnight voucher evidence requires at least one charged night',
    });
  if (
    chargedDates.some((date) => !entries.some((entry) => entry.date === date))
  )
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'breakdown'],
      message: 'Pricing breakdown must include every charged stay date',
    });
  if (
    voucher.applicationBasis === 'PER_NIGHT' &&
    entries.some(
      (entry) =>
        entry.unit !== 'PER_NIGHT' &&
        chargeTypeOf(entry) !== 'ADDITIONAL_GUEST',
    )
  )
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'breakdown'],
      message: 'Per-night vouchers require nightly package pricing lines',
    });
  const eligibleLines =
    voucher.chargeScope === 'PACKAGE_ONLY'
      ? lines
      : lines.concat(
          snapshot.extras.flatMap((extra) => {
            if (voucher.applicationBasis === 'PER_NIGHT') {
              if (extra.pricingMode !== 'PER_NIGHT') return [];
              if (extra.quantity !== snapshot.stay.numberOfNights)
                ctx.addIssue({
                  code: 'custom',
                  path: ['extras'],
                  message:
                    'Per-night extra quantity must equal the stay nights',
                });
              return Array.from(
                { length: snapshot.stay.numberOfNights },
                (_, index) => {
                  const date = addDays(snapshot.stay.startDate, index);
                  return {
                    type: 'EXTRA' as const,
                    lineId: extra.id,
                    date,
                    eligible: cents(extra.unitPrice),
                  };
                },
              );
            }
            return [
              {
                type: 'EXTRA' as const,
                lineId: extra.id,
                date: snapshot.stay.startDate,
                eligible: cents(extra.subtotal),
              },
            ];
          }),
        );
  for (const line of lines)
    if (!inStay(line.date))
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'breakdown'],
        message: 'Pricing breakdown contains a date outside the saved stay',
      });
  const grouped = new Map<string, ExpectedLine[]>();
  for (const line of eligibleLines) {
    const key =
      voucher.applicationBasis === 'PER_NIGHT' ? line.date : 'SUBTOTAL';
    grouped.set(key, [...(grouped.get(key) ?? []), line]);
  }
  const discountFor = (eligible: bigint) =>
    voucher.discountType === 'PERCENTAGE'
      ? percentageDiscount(eligible, value)
      : eligible < value
        ? eligible
        : value;
  const expectedByGroup = new Map<string, bigint>();
  for (const [key, group] of grouped)
    expectedByGroup.set(
      key,
      discountFor(group.reduce((sum, line) => sum + line.eligible, 0n)),
    );
  const expectedDiscount = [...expectedByGroup.values()].reduce(
    (sum, amount) => sum + amount,
    0n,
  );
  if (discount !== expectedDiscount)
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'discountAmount'],
      message:
        'Discount does not match the saved voucher rule and eligible lines',
    });
  const allocationRows = allocations ?? [];
  const hasIdentity = allocationRows.some(
    (allocation) =>
      allocation.type !== undefined || allocation.lineId !== undefined,
  );
  if (hasIdentity)
    validateLineAllocations(
      allocationRows,
      eligibleLines,
      expectedByGroup,
      ctx,
    );
  else validateLegacyAllocations(allocationRows, grouped, expectedByGroup, ctx);
}

function validateLineAllocations(
  allocations: z.infer<typeof discountAllocationSchema>[],
  expected: ExpectedLine[],
  expectedByGroup: Map<string, bigint>,
  ctx: z.RefinementCtx,
) {
  const expectedByKey = new Map(
    expected.map((line) => [lineKey(line.type, line.lineId, line.date), line]),
  );
  const seen = new Set<string>();
  const groupTotals = new Map<string, bigint>();
  for (const allocation of allocations) {
    if (!allocation.type || !allocation.lineId) {
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message: 'Allocation identity must include type and lineId',
      });
      continue;
    }
    const date = allocation.date;
    if (!date) {
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message: 'Line allocations require a date',
      });
      continue;
    }
    const line = expectedByKey.get(
      lineKey(allocation.type, allocation.lineId, date),
    );
    const key = lineKey(allocation.type, allocation.lineId, date);
    if (!line || seen.has(key)) {
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message:
          'Allocation does not identify an eligible pricing line exactly once',
      });
      continue;
    }
    seen.add(key);
    if (cents(allocation.eligibleAmount) !== line.eligible)
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message: 'Allocation eligible amount does not match the saved line',
      });
    const amount = cents(allocation.discountAmount);
    if (amount > line.eligible)
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message: 'Line discount cannot exceed its eligible amount',
      });
    const group = expectedByGroup.has('SUBTOTAL') ? 'SUBTOTAL' : date;
    groupTotals.set(group, (groupTotals.get(group) ?? 0n) + amount);
  }
  if (seen.size !== expected.length)
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'discountAllocations'],
      message: 'Every eligible pricing line requires allocation evidence',
    });
  for (const [group, amount] of expectedByGroup)
    if (groupTotals.get(group) !== amount)
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message:
          'Line allocations must equal the discount for each pricing group',
      });
}

function validateLegacyAllocations(
  allocations: z.infer<typeof discountAllocationSchema>[],
  grouped: Map<string, ExpectedLine[]>,
  expectedByGroup: Map<string, bigint>,
  ctx: z.RefinementCtx,
) {
  const seen = new Set<string>();
  for (const allocation of allocations) {
    const group = allocation.date === null ? 'SUBTOTAL' : allocation.date;
    const lines = grouped.get(group);
    const expectedEligible = lines?.reduce(
      (sum, line) => sum + line.eligible,
      0n,
    );
    if (
      !lines ||
      expectedEligible !== cents(allocation.eligibleAmount) ||
      seen.has(group)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message: 'Legacy allocation does not match the eligible pricing group',
      });
    if (cents(allocation.discountAmount) > (expectedEligible ?? 0n))
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message: 'Legacy allocation cannot exceed its eligible amount',
      });
    seen.add(group);
  }
  if (seen.size !== expectedByGroup.size)
    ctx.addIssue({
      code: 'custom',
      path: ['pricing', 'discountAllocations'],
      message: 'Every eligible pricing group requires allocation evidence',
    });
  for (const [group, expected] of expectedByGroup) {
    const actual = allocations
      .filter(
        (allocation) =>
          (allocation.date === null ? 'SUBTOTAL' : allocation.date) === group,
      )
      .reduce((sum, allocation) => sum + cents(allocation.discountAmount), 0n);
    if (actual !== expected)
      ctx.addIssue({
        code: 'custom',
        path: ['pricing', 'discountAllocations'],
        message: 'Allocations must equal the discount for each pricing group',
      });
  }
}

function lineKey(type: AllocationType, lineId: string, date: string) {
  return `${type}:${lineId}:${date}`;
}

function addDays(start: string, offset: number) {
  const date = new Date(`${start}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export const bookingPaymentPublicSnapshotSchema = snapshotFields.pick({
  package: true,
  stay: true,
  contact: true,
  specialRequests: true,
  extras: true,
  pricing: true,
});

export function snapshotStayTimes(snapshot: BookingPaymentSnapshot) {
  return snapshot.version >= 2 && snapshot.schedule
    ? snapshot.schedule
    : legacyStayTimes(snapshot.package.type);
}

export type BookingPaymentSnapshot = z.infer<
  typeof bookingPaymentSnapshotSchema
>;
