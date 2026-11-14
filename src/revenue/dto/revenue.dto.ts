import { receivingAccountSnapshotSchema } from '../../settings/dto/payment-accounts.dto';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PaymentMethod } from '../../generated/prisma/enums';

const filterFields = {
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  source: z.enum(['ALL', 'BOOKING', 'EQUIPMENT_RENTAL']).default('ALL'),
  method: z.enum(PaymentMethod).optional(),
};
const range = (v: { from?: string; to?: string }, c: z.RefinementCtx) => {
  if (
    !!v.from !== !!v.to ||
    (v.from &&
      v.to &&
      (v.from > v.to ||
        (Date.parse(v.to) - Date.parse(v.from)) / 86400000 >= 366))
  )
    c.addIssue({
      code: 'custom',
      path: ['to'],
      message: 'Provide both dates in order, spanning at most 366 days',
    });
};
export class RevenueQueryDto extends createZodDto(
  z.object(filterFields).strict().superRefine(range),
) {}
export class RevenueTrendsQueryDto extends createZodDto(
  z
    .object({
      ...filterFields,
      groupBy: z.enum(['DAY', 'MONTH']).default('DAY'),
    })
    .strict()
    .superRefine(range),
) {}
export class RevenueTransactionsQueryDto extends createZodDto(
  z
    .object({
      ...filterFields,
      direction: z.enum(['ALL', 'IN', 'OUT']).default('ALL'),
      status: z.enum(['ALL', 'ACTIVE', 'VOIDED']).default('ALL'),
      page: z.coerce.number().int().min(1).max(100000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    })
    .strict()
    .superRefine(range),
) {}
export class SalesQueryDto extends createZodDto(
  z
    .object({ from: filterFields.from, to: filterFields.to })
    .strict()
    .superRefine(range),
) {}
const money = z.string().regex(/^-?\d+\.\d{2}$/);
const source = z.enum(['BOOKING', 'EQUIPMENT_RENTAL']);
const totals = z.object({
  moneyReceived: money,
  refundsPaid: money,
  netRevenue: money,
  paymentCount: z.number().int().nonnegative(),
  refundCount: z.number().int().nonnegative(),
});
const metadata = {
  currency: z.literal('PHP'),
  timezone: z.literal('Asia/Manila'),
  generatedAt: z.iso.datetime(),
  filters: z.object({
    from: z.iso.date(),
    to: z.iso.date(),
    source: filterFields.source,
    method: z.enum(PaymentMethod).nullable(),
  }),
};
export class RevenueSummaryResponseDto extends createZodDto(
  z.object({
    ...metadata,
    totals,
    bySource: z.array(totals.extend({ source })),
    byMethod: z.array(totals.extend({ method: z.enum(PaymentMethod) })),
    cumulative: z.object({
      asOf: z.iso.datetime(),
      scope: z.literal('ALL_SOURCES_ALL_METHODS'),
      netCollectedToDate: money,
      outstandingAgreedRefunds: money,
    }),
  }),
) {}
export class RevenueTrendsResponseDto extends createZodDto(
  z.object({
    ...metadata,
    groupBy: z.enum(['DAY', 'MONTH']),
    data: z.array(totals.extend({ bucket: z.string() })),
  }),
) {}
export const movementSchema = z.object({
  id: z.uuid(),
  reference: z.string(),
  direction: z.enum(['IN', 'OUT']),
  amount: money,
  movementAt: z.iso.datetime(),
  source,
  method: z.enum(PaymentMethod),
  receivingAccountId: z.uuid().nullable(),
  receivingAccountSnapshot: receivingAccountSnapshotSchema.nullable(),
  status: z.enum(['ACTIVE', 'VOIDED']),
  voidedAt: z.iso.datetime().nullable(),
  includedInTotals: z.boolean(),
  paymentId: z.uuid(),
  paymentReference: z.string(),
  externalReference: z.string().nullable(),
  hasEvidence: z.boolean(),
  reservationId: z.uuid().nullable(),
  bookingReference: z.string().nullable(),
  equipmentRentalId: z.uuid().nullable(),
  rentalReference: z.string().nullable(),
});
export class RevenueTransactionsResponseDto extends createZodDto(
  z.object({
    ...metadata,
    direction: z.enum(['ALL', 'IN', 'OUT']),
    status: z.enum(['ALL', 'ACTIVE', 'VOIDED']),
    data: z.array(movementSchema),
    pagination: z.object({
      page: z.number(),
      limit: z.number(),
      total: z.number(),
      totalPages: z.number(),
    }),
  }),
) {}
export class SalesSummaryResponseDto extends createZodDto(
  z.object({
    currency: z.literal('PHP'),
    timezone: z.literal('Asia/Manila'),
    generatedAt: z.iso.datetime(),
    filters: z.object({ from: z.iso.date(), to: z.iso.date() }),
    bookingGrossSales: money,
    bookingDiscounts: money,
    bookingSales: money,
    rentalSales: money,
    completedSales: money,
    completedStayCount: z.number().int(),
    retainedCancellationFees: money,
    cancellationCount: z.number().int(),
    legacyCompletedStaysWithoutSnapshot: z.number().int(),
  }),
) {}
