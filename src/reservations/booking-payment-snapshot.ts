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
  ]),
  schedule: stayTimePolicySchema.optional(),
  package: z.object({
    id: z.uuid(),
    name: z.string(),
    type: z.enum(['DAY_TOUR', 'OVERNIGHT']),
    pricingMode: z.enum(['PER_PERSON', 'FIXED']),
    basePrice: money.nullable(),
    entrancePricePerGuest: money.nullable(),
    includedGuests: z.number().int().positive().nullable(),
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
    packageSubtotal: money,
    entranceSubtotal: money,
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
      const allocated = (snapshot.pricing.discountAllocations ?? []).reduce(
        (sum, allocation) =>
          sum + BigInt(allocation.discountAmount.replace('.', '')),
        0n,
      );
      if (!entries?.length)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'breakdown'],
          message: 'Version 5 requires a pricing breakdown',
        });
      if (discount > gross)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'discountAmount'],
          message: 'Discount cannot exceed the gross booking amount',
        });
      if (allocated !== discount)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'discountAllocations'],
          message: 'Discount allocations must equal the discount amount',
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
      if (!snapshot.pricing.voucher && discount !== 0n)
        ctx.addIssue({
          code: 'custom',
          path: ['pricing', 'voucher'],
          message: 'A discount requires voucher evidence',
        });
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
