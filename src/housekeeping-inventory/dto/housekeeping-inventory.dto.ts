import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const id = z.uuid();
const decimalQuantity = z
  .string()
  .trim()
  .regex(/^\d{1,11}(\.\d{1,3})?$/, 'Use a quantity with at most 3 decimals')
  .refine((value) => Number(value) > 0, 'Quantity must be greater than zero');
const decimalThreshold = z
  .string()
  .trim()
  .regex(/^\d{1,11}(\.\d{1,3})?$/, 'Use a threshold with at most 3 decimals');
const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional();
const materialKind = z.enum(['CONSUMABLE', 'LINEN']);
const materialStatus = z.enum(['ACTIVE', 'INACTIVE']);
const movementType = z.enum([
  'STOCK_IN',
  'ISSUE',
  'RETURN_TO_STOCK',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
]);
const stockState = z.enum(['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK']);
const pagination = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
const userSummary = z.object({
  id,
  firstName: z.string(),
  lastName: z.string(),
  role: z.string(),
});
const materialSummary = z.object({
  id,
  sku: z.string(),
  name: z.string(),
  kind: materialKind,
  unitOfMeasure: z.string(),
});

const movementLine = z.object({
  id,
  material: materialSummary,
  quantity: z.string(),
  beforeQuantity: z.string(),
  afterQuantity: z.string(),
});

const materialResponse = z.object({
  id,
  sku: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: materialKind,
  unitOfMeasure: z.string(),
  lowStockThreshold: z.string(),
  onHandQuantity: z.string(),
  stockState,
  status: materialStatus,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const movementResponse = z.object({
  id,
  type: movementType,
  housekeepingTaskId: id.nullable(),
  sourceMovementId: id.nullable(),
  reference: z.string().nullable(),
  reason: z.string().nullable(),
  createdBy: userSummary,
  lines: z.array(movementLine),
  createdAt: z.iso.datetime(),
});

export class HousekeepingMaterialIdParamsDto extends createZodDto(
  z.object({ id }),
) {}

export class CreateHousekeepingMaterialDto extends createZodDto(
  z.object({
    sku: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .transform((value) => value.toUpperCase()),
    name: z.string().trim().min(1).max(150),
    description: nullableText(1000),
    kind: materialKind,
    unitOfMeasure: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9 _-]+$/)
      .transform((value) => value.toUpperCase()),
    lowStockThreshold: decimalThreshold.default('0'),
  }),
) {}

export class UpdateHousekeepingMaterialDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(1).max(150).optional(),
      description: nullableText(1000),
      unitOfMeasure: z
        .string()
        .trim()
        .min(1)
        .max(32)
        .regex(/^[A-Za-z0-9 _-]+$/)
        .transform((value) => value.toUpperCase())
        .optional(),
      lowStockThreshold: decimalThreshold.optional(),
      status: materialStatus.optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      { message: 'At least one field must be provided' },
    ),
) {}

export class ListHousekeepingMaterialsQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().min(1).max(150).optional(),
    kind: materialKind.optional(),
    status: materialStatus.optional(),
    stockState: stockState.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class CreateHousekeepingMaterialMovementDto extends createZodDto(
  z
    .object({
      type: movementType,
      idempotencyKey: id,
      housekeepingTaskId: id.nullable().optional(),
      sourceMovementId: id.nullable().optional(),
      reference: nullableText(150),
      reason: nullableText(500),
      lines: z
        .array(z.object({ materialId: id, quantity: decimalQuantity }))
        .min(1)
        .max(100),
    })
    .superRefine((data, context) => {
      const ids = data.lines.map((line) => line.materialId);
      if (new Set(ids).size !== ids.length) {
        context.addIssue({
          code: 'custom',
          path: ['lines'],
          message: 'Each material may appear only once per movement',
        });
      }
      if (
        (data.type === 'ADJUSTMENT_IN' || data.type === 'ADJUSTMENT_OUT') &&
        !data.reason
      ) {
        context.addIssue({
          code: 'custom',
          path: ['reason'],
          message: 'Adjustments require a reason',
        });
      }
    }),
) {}

export class ListHousekeepingMaterialMovementsQueryDto extends createZodDto(
  z.object({
    type: movementType.optional(),
    materialId: id.optional(),
    housekeepingTaskId: id.optional(),
    createdByUserId: id.optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class HousekeepingMaterialResponseDto extends createZodDto(
  materialResponse,
) {}

export class HousekeepingMaterialListResponseDto extends createZodDto(
  z.object({ data: z.array(materialResponse), pagination }),
) {}

export class HousekeepingMaterialMovementResponseDto extends createZodDto(
  movementResponse,
) {}

export class HousekeepingMaterialMovementListResponseDto extends createZodDto(
  z.object({ data: z.array(movementResponse), pagination }),
) {}

export type MaterialMovementType = z.infer<typeof movementType>;
