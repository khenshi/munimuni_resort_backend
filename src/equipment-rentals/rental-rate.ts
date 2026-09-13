import { z } from 'zod';
import { Prisma } from '../generated/prisma/client';
import { stayTimeSchema } from '../reservations/stay-schedule';

const purchaseInput = z
  .object({
    issuedAt: z.date(),
    openingTime: stayTimeSchema,
    cutoffTime: stayTimeSchema,
    pricingMode: z.enum(['PER_INTERVAL', 'PER_HOUR', 'PER_DAY', 'PER_USE']),
    price: z
      .string()
      .regex(/^\d{1,10}(\.\d{1,2})?$/)
      .refine(
        (value) => new Prisma.Decimal(value).gt(0),
        'Price must be positive',
      ),
    intervalMinutes: z.number().int().min(1).max(1440).nullable(),
    blocks: z.number().int().min(1).max(1440),
    quantity: z.number().int().min(1).max(10000),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.openingTime >= value.cutoffTime)
      context.addIssue({
        code: 'custom',
        message: 'Opening must be before cutoff',
      });
    if (
      (value.pricingMode === 'PER_INTERVAL') !==
      (value.intervalMinutes !== null)
    )
      context.addIssue({
        code: 'custom',
        message: 'Minutes apply only to interval pricing',
      });
    if (
      ['PER_USE', 'PER_DAY'].includes(value.pricingMode) &&
      value.blocks !== 1
    )
      context.addIssue({
        code: 'custom',
        message: 'Per-use and daily rentals require one block',
      });
  });

export const rentalRateSnapshotSchema = z
  .object({
    version: z.literal(1),
    timezone: z.literal('Asia/Manila'),
    serviceDate: z.iso.date(),
    openingTime: stayTimeSchema,
    cutoffTime: stayTimeSchema,
    pricingMode: z.enum(['PER_INTERVAL', 'PER_HOUR', 'PER_DAY', 'PER_USE']),
    price: z.string().regex(/^\d{1,10}\.\d{2}$/),
    intervalMinutes: z.number().int().positive().nullable(),
    blocks: z.number().int().positive(),
    quantity: z.number().int().positive(),
    amount: z.string().regex(/^\d{1,10}\.\d{2}$/),
    startsAt: z.iso.datetime(),
    dueAt: z.iso.datetime(),
  })
  .strict()
  .superRefine((value, context) => {
    const startsAt = new Date(value.startsAt);
    const dueAt = new Date(value.dueAt);
    const localDate = new Date(startsAt.getTime() + 8 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const opening = new Date(
      `${value.serviceDate}T${value.openingTime}:00+08:00`,
    );
    const cutoff = new Date(
      `${value.serviceDate}T${value.cutoffTime}:00+08:00`,
    );
    const timed = ['PER_INTERVAL', 'PER_HOUR'].includes(value.pricingMode);
    const expectedDue =
      timed && value.intervalMinutes !== null
        ? startsAt.getTime() + value.intervalMinutes * value.blocks * 60000
        : cutoff.getTime();
    if (
      value.openingTime >= value.cutoffTime ||
      localDate !== value.serviceDate ||
      startsAt < opening ||
      startsAt >= cutoff ||
      dueAt.getTime() !== expectedDue ||
      dueAt > cutoff
    )
      context.addIssue({
        code: 'custom',
        message: 'Invalid purchased schedule',
      });
    if (
      (timed &&
        (value.intervalMinutes === null || value.intervalMinutes > 1440)) ||
      (!timed && (value.intervalMinutes !== null || value.blocks !== 1)) ||
      (value.pricingMode === 'PER_HOUR' && value.intervalMinutes !== 60)
    )
      context.addIssue({
        code: 'custom',
        message: 'Invalid purchased interval',
      });
    if (
      new Prisma.Decimal(value.price).lte(0) ||
      !new Prisma.Decimal(value.price)
        .mul(value.blocks)
        .mul(value.quantity)
        .eq(value.amount)
    )
      context.addIssue({ code: 'custom', message: 'Invalid purchased amount' });
  });

// Pure purchase calculation; inventory, full payment and stay eligibility are
// rechecked by the future issuance transaction. This function creates no hold.
export function calculateRentalPurchase(
  input: z.input<typeof purchaseInput>,
): z.infer<typeof rentalRateSnapshotSchema> {
  const value = purchaseInput.parse(input);
  const serviceDate = new Date(value.issuedAt.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const opening = new Date(`${serviceDate}T${value.openingTime}:00+08:00`);
  const cutoff = new Date(`${serviceDate}T${value.cutoffTime}:00+08:00`);
  if (value.issuedAt < opening || value.issuedAt >= cutoff)
    throw new Error('Outside rental operating hours');
  const intervalMinutes =
    value.pricingMode === 'PER_HOUR' ? 60 : value.intervalMinutes;
  const dueAt =
    intervalMinutes === null
      ? cutoff
      : new Date(
          value.issuedAt.getTime() + intervalMinutes * value.blocks * 60 * 1000,
        );
  if (dueAt > cutoff) throw new Error('Purchased time exceeds cutoff');
  const amount = new Prisma.Decimal(value.price)
    .mul(value.blocks)
    .mul(value.quantity);
  if (amount.gt('9999999999.99'))
    throw new Error('Rental amount exceeds supported limit');
  return rentalRateSnapshotSchema.parse({
    version: 1,
    timezone: 'Asia/Manila',
    serviceDate,
    openingTime: value.openingTime,
    cutoffTime: value.cutoffTime,
    pricingMode: value.pricingMode,
    price: new Prisma.Decimal(value.price).toFixed(2),
    intervalMinutes,
    blocks: value.blocks,
    quantity: value.quantity,
    amount: amount.toFixed(2),
    startsAt: value.issuedAt.toISOString(),
    dueAt: dueAt.toISOString(),
  });
}
