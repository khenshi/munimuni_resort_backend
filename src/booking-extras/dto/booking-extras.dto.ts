import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const packageType = z.enum(['DAY_TOUR', 'OVERNIGHT']);
const status = z.enum(['ACTIVE', 'INACTIVE']);
const pricingMode = z.enum(['FLAT', 'PER_GUEST', 'PER_NIGHT', 'PER_QUANTITY']);
const effect = z.enum(['NONE', 'EARLY_CHECK_IN']);
const money = z
  .string()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Use an amount with at most 2 decimals')
  .refine((value) => Number(value) > 0, 'Price must be greater than zero');
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');

const fields = z.object({
  name: z.string().trim().min(1).max(150),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .transform((value) => value.toLowerCase())
    .pipe(
      z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a URL-safe slug'),
    ),
  description: z.string().trim().max(1000).nullable().optional(),
  status,
  applicablePackageTypes: z.array(packageType).min(1).max(2),
  pricingMode,
  price: money,
  maxQuantity: z.number().int().min(1).max(100).nullable().optional(),
  effect,
  earlyCheckInTime: clock.nullable().optional(),
});

function validateRules(
  data: Omit<z.infer<typeof fields>, 'slug'>,
  context: z.RefinementCtx,
) {
  if (
    new Set(data.applicablePackageTypes).size !==
    data.applicablePackageTypes.length
  ) {
    context.addIssue({
      code: 'custom',
      path: ['applicablePackageTypes'],
      message: 'Package types must be unique',
    });
  }
  if (data.pricingMode === 'PER_QUANTITY' && data.maxQuantity == null) {
    context.addIssue({
      code: 'custom',
      path: ['maxQuantity'],
      message: 'Per-quantity extras require a maximum quantity',
    });
  }
  if (data.pricingMode !== 'PER_QUANTITY' && data.maxQuantity != null) {
    context.addIssue({
      code: 'custom',
      path: ['maxQuantity'],
      message: 'Only per-quantity extras use a maximum quantity',
    });
  }
  if (data.effect === 'EARLY_CHECK_IN') {
    if (data.earlyCheckInTime == null) {
      context.addIssue({
        code: 'custom',
        path: ['earlyCheckInTime'],
        message: 'Early check-in extras require a time',
      });
    }
    if (
      data.applicablePackageTypes.length !== 1 ||
      data.applicablePackageTypes[0] !== 'OVERNIGHT'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['applicablePackageTypes'],
        message: 'Early check-in applies only to overnight packages',
      });
    }
  } else if (data.earlyCheckInTime != null) {
    context.addIssue({
      code: 'custom',
      path: ['earlyCheckInTime'],
      message: 'Only early check-in extras use an early check-in time',
    });
  }
}

export class BookingExtraIdParamsDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}
export class CreateBookingExtraDto extends createZodDto(
  fields
    .omit({ slug: true })
    .extend({
      status: status.default('INACTIVE'),
      effect: effect.default('NONE'),
    })
    .superRefine(validateRules),
) {}
export class UpdateBookingExtraDto extends createZodDto(
  fields
    .partial()
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      { message: 'At least one field must be provided' },
    ),
) {}

export const bookingExtraResponseSchema = fields.extend({
  id: z.uuid(),
  description: z.string().nullable(),
  maxQuantity: z.number().int().positive().nullable(),
  earlyCheckInTime: clock.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export class BookingExtraResponseDto extends createZodDto(
  bookingExtraResponseSchema,
) {}
export class ListBookingExtrasQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().min(1).max(150).optional(),
    status: status.optional(),
    packageType: packageType.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}
export class BookingExtraListResponseDto extends createZodDto(
  z.object({
    data: z.array(bookingExtraResponseSchema),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}
const publicResponse = bookingExtraResponseSchema.omit({
  status: true,
  createdAt: true,
  updatedAt: true,
});
export class ListPublicBookingExtrasQueryDto extends createZodDto(
  z.object({ packageType }),
) {}
export class PublicBookingExtraListResponseDto extends createZodDto(
  z.object({ data: z.array(publicResponse) }),
) {}
