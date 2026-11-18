import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const normalizeVoucherCode = (value: string) =>
  value.trim().toUpperCase();
export const voucherCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{2,63}$/);
const decimal = z
  .string()
  .regex(/^\d{1,10}(\.\d{1,2})?$/)
  .refine((value) => /[1-9]/.test(value), 'Value must be positive');
const fields = z.object({
  code: voucherCodeSchema,
  name: z.string().trim().min(1).max(150),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  discountType: z.enum(['PERCENTAGE', 'AMOUNT']),
  value: decimal,
  maxRedemptions: z.number().int().positive().max(2147483647).nullable(),
  applicationBasis: z.enum(['SUBTOTAL', 'PER_NIGHT']),
  chargeScope: z.enum(['PACKAGE_ONLY', 'PACKAGE_AND_EXTRAS']),
  packageType: z.enum(['DAY_TOUR', 'OVERNIGHT']).nullable(),
  packageIds: z.array(z.uuid()).max(100),
  startsAt: z.iso.datetime({ offset: true }).nullable(),
  endsAt: z.iso.datetime({ offset: true }).nullable(),
});
export const voucherDefinitionSchema = fields.superRefine((value, ctx) => {
  if (
    value.discountType === 'PERCENTAGE' &&
    /^\d{1,10}(\.\d{1,2})?$/.test(value.value)
  ) {
    const [whole, fraction = ''] = value.value.split('.');
    if (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')) > 10000n)
      ctx.addIssue({ code: 'custom', message: 'Percentage cannot exceed 100' });
  }
  if (
    value.applicationBasis === 'PER_NIGHT' &&
    value.packageType !== 'OVERNIGHT'
  )
    ctx.addIssue({
      code: 'custom',
      message: 'Per-night vouchers require overnight package eligibility',
    });
  if (new Set(value.packageIds).size !== value.packageIds.length)
    ctx.addIssue({ code: 'custom', message: 'Package targets must be unique' });
  if (
    value.startsAt &&
    value.endsAt &&
    new Date(value.startsAt) >= new Date(value.endsAt)
  )
    ctx.addIssue({ code: 'custom', message: 'End must be after start' });
});
const reason = z.string().trim().min(1).max(1000);
export class CreateVoucherDto extends createZodDto(voucherDefinitionSchema) {}
export class UpdateVoucherDto extends createZodDto(
  fields
    .omit({ code: true })
    .partial()
    .extend({ reason: reason.optional() })
    .refine((value) => Object.keys(value).some((key) => key !== 'reason'), {
      message: 'At least one field must be provided',
    }),
) {}
export class VoucherParamsDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}
export class ListVouchersQueryDto extends createZodDto(
  z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    search: z.string().trim().min(1).max(150).optional(),
  }),
) {}
const response = fields.extend({
  id: z.uuid(),
  code: z.string(),
  redemptionStatus: z.enum(['AVAILABLE', 'HELD', 'CONSUMED']),
  redeemedAt: z.iso.datetime().nullable(),
  redemptionsUsed: z.number().int().nonnegative(),
  value: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export class VoucherResponseDto extends createZodDto(response) {}
export class VoucherListResponseDto extends createZodDto(
  z.object({
    data: z.array(response),
    pagination: z.object({
      page: z.number().int(),
      limit: z.number().int(),
      total: z.number().int(),
      totalPages: z.number().int(),
    }),
  }),
) {}
