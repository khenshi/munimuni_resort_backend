import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { mediaImageResponseSchema } from '../../media/media.dto';

const id = z.uuid();
const trackingMode = z.enum(['INDIVIDUAL', 'QUANTITY']);
const pricingMode = z.enum(['PER_USE', 'PER_HOUR', 'PER_DAY', 'PER_INTERVAL']);
const typeStatus = z.enum(['ACTIVE', 'INACTIVE']);
const assetCondition = z.enum(['NEW', 'GOOD', 'FAIR', 'POOR', 'DAMAGED']);
const assetStatus = z.enum(['AVAILABLE', 'MAINTENANCE', 'RETIRED']);
const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional();
const money = z
  .string()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Use an amount with at most 2 decimals')
  .refine((value) => Number(value) > 0, 'Price must be greater than zero');
const pagination = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
const categorySummary = z.object({
  id,
  name: z.string(),
  isActive: z.boolean(),
});
const categoryResponse = categorySummary.extend({
  description: z.string().nullable(),
  typeCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const equipmentTypeResponse = z.object({
  id,
  category: categorySummary,
  name: z.string(),
  description: z.string().nullable(),
  trackingMode,
  capacity: z.number().int().positive().nullable(),
  isRentable: z.boolean(),
  rentalIntervalMinutes: z.number().int().positive().nullable(),
  rentalPrice: z.string().nullable(),
  pricingMode: pricingMode.nullable(),
  status: typeStatus,
  images: z.array(mediaImageResponseSchema),
  stock: z.object({
    total: z.number().int().nonnegative(),
    unavailable: z.number().int().nonnegative(),
    rented: z.number().int().nonnegative(),
    available: z.number().int().nonnegative(),
  }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const typeSummary = z.object({
  id,
  name: z.string(),
  trackingMode,
  status: typeStatus,
});
const equipmentAssetResponse = z.object({
  id,
  equipmentType: typeSummary,
  code: z.string(),
  condition: assetCondition,
  status: assetStatus,
  notes: z.string().nullable(),
  images: z.array(mediaImageResponseSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export class EquipmentResourceIdParamsDto extends createZodDto(
  z.object({ id }),
) {}

export class CreateEquipmentCategoryDto extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(100),
    description: nullableText(500),
  }),
) {}

export class UpdateEquipmentCategoryDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      description: nullableText(500),
      isActive: z.boolean().optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      {
        message: 'At least one field must be provided',
      },
    ),
) {}

export class ListEquipmentCategoriesQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().min(1).max(100).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class EquipmentCategoryResponseDto extends createZodDto(
  categoryResponse,
) {}
export class EquipmentCategoryListResponseDto extends createZodDto(
  z.object({ data: z.array(categoryResponse), pagination }),
) {}

const validateRentalPolicy = (
  data: {
    isRentable: boolean;
    rentalIntervalMinutes?: number | null;
    rentalPrice?: string | null;
    pricingMode?: 'PER_USE' | 'PER_HOUR' | 'PER_DAY' | 'PER_INTERVAL' | null;
  },
  context: z.RefinementCtx,
) => {
  if (data.pricingMode === 'PER_INTERVAL' && !data.rentalIntervalMinutes) {
    context.addIssue({
      code: 'custom',
      message: 'Interval pricing requires minutes',
      path: ['rentalIntervalMinutes'],
    });
  }
  if (
    data.rentalIntervalMinutes != null &&
    data.pricingMode !== 'PER_INTERVAL'
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Minutes require interval pricing',
      path: ['rentalIntervalMinutes'],
    });
  }
  if (data.isRentable && (!data.rentalPrice || !data.pricingMode)) {
    context.addIssue({
      code: 'custom',
      message: 'Rentable equipment requires a rental price and pricing mode',
      path: ['rentalPrice'],
    });
  }
  if (!data.isRentable && (data.rentalPrice || data.pricingMode)) {
    context.addIssue({
      code: 'custom',
      message: 'Non-rentable equipment cannot have rental pricing',
      path: ['rentalPrice'],
    });
  }
};

export class CreateEquipmentTypeDto extends createZodDto(
  z
    .object({
      categoryId: id,
      name: z.string().trim().min(1).max(150),
      description: nullableText(1000),
      trackingMode,
      capacity: z.number().int().min(1).max(1000).nullable().optional(),
      isRentable: z.boolean().default(false),
      rentalIntervalMinutes: z
        .number()
        .int()
        .min(1)
        .max(1440)
        .nullable()
        .optional(),
      rentalPrice: money.nullable().optional(),
      pricingMode: pricingMode.nullable().optional(),
    })
    .superRefine(validateRentalPolicy),
) {}

export class UpdateEquipmentTypeDto extends createZodDto(
  z
    .object({
      categoryId: id.optional(),
      name: z.string().trim().min(1).max(150).optional(),
      description: nullableText(1000),
      capacity: z.number().int().min(1).max(1000).nullable().optional(),
      isRentable: z.boolean().optional(),
      rentalIntervalMinutes: z
        .number()
        .int()
        .min(1)
        .max(1440)
        .nullable()
        .optional(),
      rentalPrice: money.nullable().optional(),
      pricingMode: pricingMode.nullable().optional(),
      status: typeStatus.optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      {
        message: 'At least one field must be provided',
      },
    ),
) {}

export class ListEquipmentTypesQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().min(1).max(150).optional(),
    categoryId: id.optional(),
    trackingMode: trackingMode.optional(),
    status: typeStatus.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class EquipmentTypeResponseDto extends createZodDto(
  equipmentTypeResponse,
) {}
export class EquipmentTypeListResponseDto extends createZodDto(
  z.object({ data: z.array(equipmentTypeResponse), pagination }),
) {}

export class UpdateEquipmentStockDto extends createZodDto(
  z
    .object({
      totalQuantity: z.number().int().nonnegative(),
      unavailableQuantity: z.number().int().nonnegative(),
    })
    .refine((data) => data.unavailableQuantity <= data.totalQuantity, {
      message: 'Unavailable quantity cannot exceed total quantity',
      path: ['unavailableQuantity'],
    }),
) {}

export class CreateEquipmentAssetDto extends createZodDto(
  z.object({
    equipmentTypeId: id,
    code: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .transform((value) => value.toUpperCase()),
    condition: assetCondition.default('GOOD'),
    status: assetStatus.default('AVAILABLE'),
    notes: nullableText(1000),
  }),
) {}

export class UpdateEquipmentAssetDto extends createZodDto(
  z
    .object({
      equipmentTypeId: id.optional(),
      code: z
        .string()
        .trim()
        .min(1)
        .max(50)
        .transform((value) => value.toUpperCase())
        .optional(),
      condition: assetCondition.optional(),
      status: assetStatus.optional(),
      notes: nullableText(1000),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      {
        message: 'At least one field must be provided',
      },
    ),
) {}

export class ListEquipmentAssetsQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().min(1).max(50).optional(),
    equipmentTypeId: id.optional(),
    condition: assetCondition.optional(),
    status: assetStatus.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class EquipmentAssetResponseDto extends createZodDto(
  equipmentAssetResponse,
) {}
export class EquipmentAssetListResponseDto extends createZodDto(
  z.object({ data: z.array(equipmentAssetResponse), pagination }),
) {}
