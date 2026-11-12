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
const materialPurpose = z.enum(['WORK_SUPPLY', 'LINEN']);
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
  'STOCKROOM',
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
  purpose: materialPurpose,
  unit: materialUnitResponse,
});

export const inventoryLocationResponse = z.object({
  id,
  type: materialLocation,
  name: z.string(),
  accommodationUnitId: id.nullable(),
  accommodationUnit: z
    .object({ id, code: z.string(), name: z.string() })
    .nullable(),
});
const balanceResponse = z.object({
  id,
  quantity: z.string(),
  availableQuantity: z.string(),
  location: inventoryLocationResponse,
});
const balanceListResponse = balanceResponse.extend({
  material: materialSummary,
});

const movementLine = z.object({
  id,
  material: materialSummary,
  quantity: z.string(),
  beforeQuantity: z.string(),
  afterQuantity: z.string(),
  beforeInUseQuantity: z.string(),
  afterInUseQuantity: z.string(),
  sourceLocation: inventoryLocationResponse.nullable(),
  destinationLocation: inventoryLocationResponse.nullable(),
});

const materialResponse = z.object({
  id,
  sku: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: materialKind,
  purpose: materialPurpose,
  unit: materialUnitResponse,
  lowStockThreshold: z.string(),
  onHandQuantity: z.string(),
  inUseQuantity: z.string(),
  balances: z.array(balanceResponse),
  stockState,
  status: materialStatus,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

const movementResponse = z.object({
  id,
  type: movementType,
  housekeepingTaskId: id.nullable(),
  reservationId: id.nullable(),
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
    purpose: materialPurpose.default('WORK_SUPPLY'),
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
      purpose: materialPurpose.optional(),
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
    purpose: materialPurpose.optional(),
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
      reservationId: id.nullable().optional(),
      sourceLocationId: id.optional(),
      destinationLocationId: id.optional(),
      reference: nullableText(150),
      reason: nullableText(500),
      lines: z
        .array(z.object({ materialId: id, quantity: decimalQuantity }).strict())
        .min(1)
        .max(100),
    })
    .strict()
    .superRefine((data, context) => {
      if (
        ['STOCK_IN', 'ADJUSTMENT_IN'].includes(data.type) &&
        data.sourceLocationId
      )
        context.addIssue({
          code: 'custom',
          path: ['sourceLocationId'],
          message: 'Incoming stock cannot specify a source location',
        });
      if (
        ['CONSUME', 'DISPOSE', 'ADJUSTMENT_OUT'].includes(data.type) &&
        data.destinationLocationId
      )
        context.addIssue({
          code: 'custom',
          path: ['destinationLocationId'],
          message: 'This action cannot specify a destination location',
        });
      const outgoing = [
        'TRANSFER',
        'RETURN_TO_STOCK',
        'CONSUME',
        'DISPOSE',
      ].includes(data.type);
      if (outgoing && !data.sourceLocationId)
        context.addIssue({
          code: 'custom',
          path: ['sourceLocationId'],
          message: 'Choose the source location',
        });
      if (
        ['ISSUE', 'TRANSFER'].includes(data.type) &&
        !data.destinationLocationId
      )
        context.addIssue({
          code: 'custom',
          path: ['destinationLocationId'],
          message: 'Choose the destination location',
        });
      if (
        ['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'DISPOSE'].includes(data.type) &&
        !data.reason
      )
        context.addIssue({
          code: 'custom',
          path: ['reason'],
          message: 'Adjustments and disposal require a reason',
        });
      if (
        new Set(data.lines.map((line) => line.materialId)).size !==
        data.lines.length
      )
        context.addIssue({
          code: 'custom',
          path: ['lines'],
          message: 'Each material may appear only once per movement',
        });
    }),
) {}

export class ListHousekeepingMaterialMovementsQueryDto extends createZodDto(
  z.object({
    type: movementType.optional(),
    materialId: id.optional(),
    locationId: id.optional(),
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

export class ListHousekeepingMaterialBalancesQueryDto extends createZodDto(
  z.object({
    materialId: id.optional(),
    locationId: id.optional(),
    location: materialLocation.optional(),
    accommodationUnitId: id.optional(),
    includeZero: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .default(false),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}
export class ListInventoryLocationsQueryDto extends createZodDto(
  z.object({
    type: materialLocation.optional(),
    accommodationUnitId: id.optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(100),
  }),
) {}
export class InventoryLocationListResponseDto extends createZodDto(
  z.object({ data: z.array(inventoryLocationResponse), pagination }),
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

export class HousekeepingMaterialBalanceListResponseDto extends createZodDto(
  z.object({ data: z.array(balanceListResponse), pagination }),
) {}

export type MaterialMovementType = z.infer<typeof movementType>;

export type MaterialLocation = z.infer<typeof materialLocation>;
