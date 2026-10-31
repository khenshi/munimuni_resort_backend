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
const materialKind = z.enum(['CONSUMABLE', 'REUSABLE']);
const materialStatus = z.enum(['ACTIVE', 'INACTIVE']);
const materialUnitResponse = z.object({
  id,
  code: z.string(),
  symbol: z.string().nullable(),
  isActive: z.boolean(),
});
const movementType = z.enum([
  'STOCK_IN',
  'ISSUE',
  'TRANSFER',
  'CONSUME',
  'DISPOSE',
  'RETURN_TO_STOCK',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
]);
const materialLocation = z.enum([
  'ROOM',
  'LAUNDRY',
  'MAINTENANCE',
  'GENERAL_USE',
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
  unit: materialUnitResponse,
});

const holdingReference = z.object({
  id,
  originMovementId: id,
  location: materialLocation,
  accommodationUnitId: id.nullable(),
  accommodationUnit: z
    .object({ id, code: z.string(), name: z.string() })
    .nullable(),
  housekeepingTaskId: id.nullable(),
});
const holdingResponse = holdingReference.extend({ quantity: z.string() });
const holdingListResponse = z.object({
  id,
  originMovementId: id,
  material: materialSummary,
  quantity: z.string(),
  location: materialLocation,
  accommodationUnitId: id.nullable(),
  accommodationUnit: z
    .object({ id, code: z.string(), name: z.string() })
    .nullable(),
  housekeepingTaskId: id.nullable(),
  housekeepingTask: z
    .object({
      id,
      source: z.enum(['CHECKOUT', 'MANUAL']),
      status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
      priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
      taskType: z.object({ id, code: z.string(), name: z.string() }).nullable(),
    })
    .nullable(),
});

const movementLine = z.object({
  id,
  material: materialSummary,
  quantity: z.string(),
  beforeQuantity: z.string(),
  afterQuantity: z.string(),
  beforeInUseQuantity: z.string(),
  afterInUseQuantity: z.string(),
  sourceHolding: holdingReference.nullable(),
  destinationHolding: holdingReference.nullable(),
});

const materialResponse = z.object({
  id,
  sku: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: materialKind,
  unit: materialUnitResponse,
  lowStockThreshold: z.string(),
  onHandQuantity: z.string(),
  inUseQuantity: z.string(),
  holdings: z.array(holdingResponse),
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

export class CreateHousekeepingMaterialUnitDto extends createZodDto(
  z.object({
    code: z
      .string()
      .trim()
      .min(1)
      .max(32)
      .regex(/^[A-Za-z0-9 _-]+$/)
      .transform((value) => value.toUpperCase()),
    symbol: z
      .string()
      .trim()
      .max(16)
      .regex(/^[A-Za-z0-9 /-]+$/)
      .nullable()
      .optional(),
  }),
) {}

export class UpdateHousekeepingMaterialUnitDto extends createZodDto(
  z
    .object({
      symbol: z
        .string()
        .trim()
        .max(16)
        .regex(/^[A-Za-z0-9 /-]+$/)
        .nullable()
        .optional(),
      isActive: z.boolean().optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      { message: 'At least one field must be provided' },
    ),
) {}

export class ListHousekeepingMaterialUnitsQueryDto extends createZodDto(
  z.object({
    search: z.string().trim().min(1).max(80).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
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
    unitId: id,
    lowStockThreshold: decimalThreshold.default('0'),
  }),
) {}

export class UpdateHousekeepingMaterialDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(1).max(150).optional(),
      description: nullableText(1000),
      unitId: id.optional(),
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
      destination: z
        .object({
          location: materialLocation,
          accommodationUnitId: id.nullable().optional(),
        })
        .strict()
        .optional(),
      reference: nullableText(150),
      reason: nullableText(500),
      lines: z
        .array(
          z
            .object({
              materialId: id,
              quantity: decimalQuantity,
              sourceHoldingId: id.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(100),
    })
    .superRefine((data, context) => {
      const needsSource = [
        'TRANSFER',
        'RETURN_TO_STOCK',
        'CONSUME',
        'DISPOSE',
      ].includes(data.type);
      const needsDestination =
        data.type === 'ISSUE' || data.type === 'TRANSFER';
      if (needsDestination !== Boolean(data.destination)) {
        context.addIssue({
          code: 'custom',
          path: ['destination'],
          message: needsDestination
            ? 'Issue and transfer require a destination'
            : 'This movement cannot have a destination',
        });
      }
      if (
        data.destination?.location === 'ROOM' &&
        !data.destination.accommodationUnitId &&
        !data.housekeepingTaskId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['destination', 'accommodationUnitId'],
          message: 'Room destinations require a unit or housekeeping task',
        });
      }
      if (
        data.destination &&
        data.destination.location !== 'ROOM' &&
        data.destination.accommodationUnitId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['destination', 'accommodationUnitId'],
          message: 'Only room destinations may specify an accommodation unit',
        });
      }
      if (!needsSource && data.sourceMovementId) {
        context.addIssue({
          code: 'custom',
          path: ['sourceMovementId'],
          message: 'Only holding movements may reference an original issue',
        });
      }
      data.lines.forEach((line, index) => {
        if (needsSource !== Boolean(line.sourceHoldingId)) {
          context.addIssue({
            code: 'custom',
            path: ['lines', index, 'sourceHoldingId'],
            message: needsSource
              ? 'This movement requires a source holding for each line'
              : 'This movement cannot have a source holding',
          });
        }
      });
      const ids = data.lines.map((line) => line.materialId);
      if (new Set(ids).size !== ids.length) {
        context.addIssue({
          code: 'custom',
          path: ['lines'],
          message: 'Each material may appear only once per movement',
        });
      }
      if (
        (data.type === 'ADJUSTMENT_IN' ||
          data.type === 'ADJUSTMENT_OUT' ||
          data.type === 'DISPOSE') &&
        !data.reason
      ) {
        context.addIssue({
          code: 'custom',
          path: ['reason'],
          message: 'Adjustments and disposal require a reason',
        });
      }
    }),
) {}

export class ListHousekeepingMaterialMovementsQueryDto extends createZodDto(
  z.object({
    type: movementType.optional(),
    materialId: id.optional(),
    sourceHoldingId: id.optional(),
    location: materialLocation.optional(),
    accommodationUnitId: id.optional(),
    housekeepingTaskId: id.optional(),
    createdByUserId: id.optional(),
    createdByName: z.string().trim().min(1).max(150).optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class ListHousekeepingMaterialHoldingsQueryDto extends createZodDto(
  z.object({
    materialId: id.optional(),
    location: materialLocation.optional(),
    accommodationUnitId: id.optional(),
    housekeepingTaskId: id.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

export class HousekeepingMaterialResponseDto extends createZodDto(
  materialResponse,
) {}

export class HousekeepingMaterialUnitResponseDto extends createZodDto(
  materialUnitResponse.extend({
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  }),
) {}

export class HousekeepingMaterialUnitListResponseDto extends createZodDto(
  z.object({
    data: z.array(
      materialUnitResponse.extend({
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
      }),
    ),
    pagination,
  }),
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

export class HousekeepingMaterialHoldingListResponseDto extends createZodDto(
  z.object({ data: z.array(holdingListResponse), pagination }),
) {}

export type MaterialMovementType = z.infer<typeof movementType>;

export type MaterialLocation = z.infer<typeof materialLocation>;
