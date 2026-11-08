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
const assetCodePrefix = z
  .string()
  .trim()
  .min(1)
  .transform((value) => value.toUpperCase())
  .refine((value) => /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(value), {
    message: 'Code prefix must contain only letters, numbers, and hyphens',
  });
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
const equipmentTypeResponse = z.object({
  id,
  name: z.string(),
  description: z.string().nullable(),
  trackingMode,
  capacity: z.number().int().positive().nullable(),
  rentalIntervalMinutes: z.number().int().positive().nullable(),
  rentalPrice: z.string(),
  pricingMode,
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

const validateRentalPolicy = (
  data: {
    rentalIntervalMinutes?: number | null;
    pricingMode: 'PER_USE' | 'PER_HOUR' | 'PER_DAY' | 'PER_INTERVAL';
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
};

const rejectRemovedCatalogFields = (
  value: unknown,
  context: z.RefinementCtx,
) => {
  if (
    typeof value === 'object' &&
    value !== null &&
    Object.hasOwn(value, 'isRentable')
  ) {
    context.addIssue({
      code: 'custom',
      message:
        'isRentable is no longer supported; use status to control rental availability',
      path: ['isRentable'],
    });
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    Object.hasOwn(value, 'categoryId')
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Equipment categories are no longer supported',
      path: ['categoryId'],
    });
  }
  return value;
};

const initialStock = z
  .object({
    totalQuantity: z.number().int().nonnegative(),
    unavailableQuantity: z.number().int().nonnegative().default(0),
  })
  .refine((data) => data.unavailableQuantity <= data.totalQuantity, {
    message: 'Unavailable quantity cannot exceed total quantity',
    path: ['unavailableQuantity'],
  });

const assetGeneration = z
  .object({
    count: z.number().int().min(1).max(100),
    codePrefix: assetCodePrefix,
  })
  .superRefine((generation, context) => {
    const finalCode = `${generation.codePrefix}-${String(generation.count).padStart(2, '0')}`;
    if (finalCode.length > 50) {
      context.addIssue({
        code: 'custom',
        path: ['codePrefix'],
        message: 'Generated asset codes must be at most 50 characters',
      });
    }
  });

export class CreateEquipmentTypeDto extends createZodDto(
  z.preprocess(
    rejectRemovedCatalogFields,
    z
      .object({
        name: z.string().trim().min(1).max(150),
        description: nullableText(1000),
        trackingMode,
        capacity: z.number().int().min(1).max(1000).nullable().optional(),
        rentalIntervalMinutes: z
          .number()
          .int()
          .min(1)
          .max(1440)
          .nullable()
          .optional(),
        rentalPrice: money,
        pricingMode,
        initialStock: initialStock.optional(),
        assetGeneration: assetGeneration.optional(),
      })
      .superRefine((data, context) => {
        validateRentalPolicy(data, context);
        if (
          data.trackingMode === 'QUANTITY' &&
          data.assetGeneration !== undefined
        ) {
          context.addIssue({
            code: 'custom',
            message: 'Asset generation requires individual tracking',
            path: ['assetGeneration'],
          });
        }
        if (
          data.trackingMode === 'INDIVIDUAL' &&
          data.initialStock !== undefined
        ) {
          context.addIssue({
            code: 'custom',
            message: 'Initial stock requires quantity tracking',
            path: ['initialStock'],
          });
        }
      }),
  ),
) {}

export class UpdateEquipmentTypeDto extends createZodDto(
  z.preprocess(
    rejectRemovedCatalogFields,
    z
      .object({
        name: z.string().trim().min(1).max(150).optional(),
        description: nullableText(1000),
        capacity: z.number().int().min(1).max(1000).nullable().optional(),
        rentalIntervalMinutes: z
          .number()
          .int()
          .min(1)
          .max(1440)
          .nullable()
          .optional(),
        rentalPrice: money.optional(),
        pricingMode: pricingMode.optional(),
        status: typeStatus.optional(),
      })
      .refine(
        (data) => Object.values(data).some((value) => value !== undefined),
        {
          message: 'At least one field must be provided',
        },
      ),
  ),
) {}

export class ListEquipmentTypesQueryDto extends createZodDto(
  z.preprocess(
    rejectRemovedCatalogFields,
    z.object({
      search: z.string().trim().min(1).max(150).optional(),
      trackingMode: trackingMode.optional(),
      status: typeStatus.optional(),
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
  ),
) {}

export class EquipmentTypeResponseDto extends createZodDto(
  equipmentTypeResponse,
) {}
export class CreateEquipmentTypeResponseDto extends createZodDto(
  equipmentTypeResponse.extend({
    generatedAssets: z.array(
      equipmentAssetResponse.pick({
        id: true,
        code: true,
        condition: true,
        status: true,
      }),
    ),
  }),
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
