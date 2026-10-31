import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const id = z.uuid();
const pagination = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
const priority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const quantity = z
  .string()
  .trim()
  .regex(/^\d{1,11}(\.\d{1,3})?$/, 'Use a quantity with at most 3 decimals')
  .refine((value) => Number(value) > 0, 'Quantity must be greater than zero');
const optionalDescription = z.string().trim().max(500).nullable().optional();
const materialSummary = z.object({
  id,
  sku: z.string(),
  name: z.string(),
  kind: z.enum(['CONSUMABLE', 'REUSABLE']),
  unit: z.object({
    id,
    code: z.string(),
    symbol: z.string().nullable(),
  }),
});
const taskTypeMaterial = z.object({
  material: materialSummary,
  quantity,
});
const taskType = z.object({
  id,
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  defaultPriority: priority,
  includeRoomMaterials: z.boolean(),
  isActive: z.boolean(),
  isSystem: z.boolean(),
  materials: z.array(taskTypeMaterial),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const roomStandard = z.object({
  material: materialSummary,
  quantity,
  unit: z
    .object({
      id,
      code: z.string(),
      symbol: z.string().nullable(),
    })
    .nullable(),
});

export class HousekeepingTaskTypeIdParamsDto extends createZodDto(
  z.object({ id }),
) {}

export class CreateHousekeepingTaskTypeDto extends createZodDto(
  z.object({
    code: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .regex(/^[A-Za-z0-9_ -]+$/)
      .transform((value) => value.toUpperCase()),
    name: z.string().trim().min(1).max(100),
    description: optionalDescription,
    defaultPriority: priority.default('NORMAL'),
    includeRoomMaterials: z.boolean().default(false),
  }),
) {}

export class UpdateHousekeepingTaskTypeDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      description: optionalDescription,
      defaultPriority: priority.optional(),
      includeRoomMaterials: z.boolean().optional(),
      isActive: z.boolean().optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      { message: 'At least one field must be provided' },
    ),
) {}

export class ListHousekeepingTaskTypesQueryDto extends createZodDto(
  z.object({
    isActive: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
) {}

const materialRequirement = z.object({
  materialId: id,
  quantity,
});

export class ReplaceHousekeepingTaskTypeMaterialsDto extends createZodDto(
  z.object({
    materials: z.array(materialRequirement).max(100),
  }),
) {}

export class HousekeepingTaskTypeResponseDto extends createZodDto(taskType) {}
export class HousekeepingTaskTypeListResponseDto extends createZodDto(
  z.object({ data: z.array(taskType), pagination }),
) {}

export class AccommodationTypeMaterialStandardsParamsDto extends createZodDto(
  z.object({ id }),
) {}

export class ReplaceAccommodationTypeMaterialStandardsDto extends createZodDto(
  z.object({
    materials: z.array(materialRequirement).max(100),
  }),
) {}

export class AccommodationTypeMaterialStandardsResponseDto extends createZodDto(
  z.object({
    accommodationTypeId: id,
    materials: z.array(roomStandard),
  }),
) {}

export class AccommodationUnitMaterialAdditionsParamsDto extends createZodDto(
  z.object({ id }),
) {}

export class ReplaceAccommodationUnitMaterialAdditionsDto extends createZodDto(
  z.object({
    materials: z.array(materialRequirement).max(100),
  }),
) {}

export class AccommodationUnitMaterialAdditionsResponseDto extends createZodDto(
  z.object({
    accommodationUnitId: id,
    materials: z.array(roomStandard),
  }),
) {}
