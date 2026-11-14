import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { mediaImageResponseSchema } from '../../media/media.dto';

const packageType = z.enum(['DAY_TOUR', 'OVERNIGHT']);
const pricingMode = z.enum(['PER_PERSON', 'FIXED']);
const packageStatus = z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']);
const money = z
  .string()
  .regex(
    /^\d{1,10}(\.\d{1,2})?$/,
    'Use a positive amount with at most 2 decimals',
  )
  .refine((value) => Number(value) > 0, 'Price must be greater than zero');
const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional();
const requirementInput = z.object({
  accommodationTypeId: z.uuid(),
  quantity: z.number().int().min(1).max(100),
});
const packageFields = z.object({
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
  shortDescription: nullableText(300),
  description: nullableText(3000),
  type: packageType,
  pricingMode,
  basePrice: money,
  additionalGuestPrice: money.nullable().optional(),
  includedGuests: z.number().int().min(0).max(1000).nullable().optional(),
  maxGuests: z.number().int().min(1).max(100).nullable().optional(),
  status: packageStatus,
  requirements: z.array(requirementInput).max(100),
  inclusions: z.array(z.string().trim().min(1).max(300)).max(100),
});

const validatePackageRules = (
  data: z.infer<typeof packageFields>,
  context: z.RefinementCtx,
) => {
  const requirementIds = data.requirements.map(
    ({ accommodationTypeId }) => accommodationTypeId,
  );
  if (new Set(requirementIds).size !== requirementIds.length) {
    context.addIssue({
      code: 'custom',
      path: ['requirements'],
      message: 'Each accommodation type may appear only once',
    });
  }
  if (
    data.maxGuests !== null &&
    data.maxGuests !== undefined &&
    data.includedGuests !== null &&
    data.includedGuests !== undefined &&
    data.includedGuests > data.maxGuests
  ) {
    context.addIssue({
      code: 'custom',
      path: ['includedGuests'],
      message: 'Included guests cannot exceed maximum guests',
    });
  }
  if (data.type === 'DAY_TOUR') {
    if (data.maxGuests !== null && data.maxGuests !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['maxGuests'],
        message: 'Day-tour packages use the shared daily capacity',
      });
    }
    if (data.pricingMode === 'PER_PERSON') {
      if (data.includedGuests !== null && data.includedGuests !== undefined) {
        context.addIssue({
          code: 'custom',
          path: ['includedGuests'],
          message: 'Per-person day tours do not use included guests',
        });
      }
      if (
        data.additionalGuestPrice !== null &&
        data.additionalGuestPrice !== undefined
      ) {
        context.addIssue({
          code: 'custom',
          path: ['additionalGuestPrice'],
          message: 'Per-person day tours do not use an additional-guest rate',
        });
      }
    } else {
      if (data.includedGuests === null || data.includedGuests === undefined) {
        context.addIssue({
          code: 'custom',
          path: ['includedGuests'],
          message: 'Fixed day-tour packages require a good-for guest count',
        });
      }
    }
  }
  if (data.type === 'OVERNIGHT') {
    if (data.pricingMode !== 'FIXED') {
      context.addIssue({
        code: 'custom',
        path: ['pricingMode'],
        message: 'Overnight packages use fixed pricing',
      });
    }
    if (data.includedGuests === null || data.includedGuests === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['includedGuests'],
        message: 'Overnight packages require an included guest count',
      });
    }
    if (data.maxGuests === null || data.maxGuests === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['maxGuests'],
        message: 'Overnight packages require a maximum guest count',
      });
    }
    if (data.requirements.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['requirements'],
        message: 'Overnight packages require accommodation',
      });
    }
    if (
      data.maxGuests !== null &&
      data.maxGuests !== undefined &&
      data.includedGuests !== null &&
      data.includedGuests !== undefined &&
      data.maxGuests > data.includedGuests &&
      (data.additionalGuestPrice === null ||
        data.additionalGuestPrice === undefined)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['additionalGuestPrice'],
        message:
          'Overnight packages with additional capacity require an additional-guest rate',
      });
    }
  }
};

export class PackageIdParamsDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}

export class CreatePackageDto extends createZodDto(
  packageFields
    .extend({
      status: packageStatus.default('DRAFT'),
      requirements: z.array(requirementInput).max(100).default([]),
      inclusions: z
        .array(z.string().trim().min(1).max(300))
        .max(100)
        .default([]),
    })
    .superRefine(validatePackageRules),
) {}

export class UpdatePackageDto extends createZodDto(
  packageFields
    .partial()
    .extend({ reason: z.string().trim().min(1).max(1000).optional() })
    .refine((data) => data.status !== 'INACTIVE' || !!data.reason, {
      message: 'A reason is required for deactivation',
      path: ['reason'],
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      {
        message: 'At least one field must be provided',
      },
    ),
) {}

const accommodationSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  maxGuests: z.number().int().positive(),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  images: z.array(mediaImageResponseSchema),
});
const packageResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  shortDescription: z.string().nullable(),
  description: z.string().nullable(),
  type: packageType,
  pricingMode,
  basePrice: z.string(),
  additionalGuestPrice: z.string().nullable(),
  includedGuests: z.number().int().nonnegative().nullable(),
  maxGuests: z.number().int().positive().nullable(),
  status: packageStatus,
  requirements: z.array(
    z.object({
      accommodationType: accommodationSummary,
      quantity: z.number().int().positive(),
    }),
  ),
  inclusions: z.array(z.string()),
  images: z.array(mediaImageResponseSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export class PackageResponseDto extends createZodDto(packageResponse) {}

export class ListPackagesQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().min(1).max(150).optional(),
    type: packageType.optional(),
    status: packageStatus.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class PackageListResponseDto extends createZodDto(
  z.object({
    data: z.array(packageResponse),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}

const publicPackageResponse = packageResponse
  .omit({ status: true, createdAt: true, updatedAt: true })
  .extend({
    requirements: z.array(
      z.object({
        accommodationType: accommodationSummary.omit({ status: true }),
        quantity: z.number().int().positive(),
      }),
    ),
  });

export class PublicPackageSlugParamsDto extends createZodDto(
  z.object({
    slug: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .transform((value) => value.toLowerCase())
      .pipe(
        z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a URL-safe slug'),
      ),
  }),
) {}

export class ListPublicPackagesQueryDto extends createZodDto(
  z.object({
    type: packageType.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class PublicPackageResponseDto extends createZodDto(
  publicPackageResponse,
) {}

export class PublicPackageListResponseDto extends createZodDto(
  z.object({
    data: z.array(publicPackageResponse),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}
