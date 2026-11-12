import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { mediaImageResponseSchema } from '../../media/media.dto';

const id = z.uuid();
const optionalDescription = (max: number) =>
  z.string().trim().max(max).nullable().optional();
const pagination = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
const listQuery = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const amenitySchema = z.object({
  id,
  name: z.string(),
  description: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const accommodationTypeStatus = z.enum(['ACTIVE', 'INACTIVE']);
const accommodationTypeSummarySchema = z.object({
  id,
  name: z.string(),
  maxGuests: z.number().int().positive(),
  status: accommodationTypeStatus,
});
const accommodationTypeSchema = accommodationTypeSummarySchema.extend({
  description: z.string().nullable(),
  amenities: z.array(amenitySchema),
  images: z.array(mediaImageResponseSchema),
  unitCount: z.number().int().nonnegative(),
  activeUnitCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const accommodationUnitStatus = z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE']);
const housekeepingStatus = z.enum(['CLEAN', 'DIRTY', 'CLEANING']);
const housekeepingTaskSummarySchema = z.object({
  id,
  source: z.enum(['CHECKOUT', 'MANUAL']),
  status: z.enum(['PENDING', 'IN_PROGRESS']),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
  reservationId: id.nullable(),
  assignedToStaffId: id.nullable(),
  createdAt: z.iso.datetime(),
});
const accommodationUnitBookingSchema = z.object({
  id,
  bookingReference: z.string(),
  status: z.enum(['CONFIRMED', 'CHECKED_IN']),
  packageName: z.string(),
  guestName: z.string(),
  guestCount: z.number().int().positive(),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
});
const accommodationUnitSchema = z.object({
  id,
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: accommodationUnitStatus,
  housekeepingStatus,
  housekeepingTask: housekeepingTaskSummarySchema.nullable(),
  accommodationType: accommodationTypeSummarySchema,
  images: z.array(mediaImageResponseSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const generatedAccommodationUnitSchema = accommodationUnitSchema.pick({
  id: true,
  code: true,
  name: true,
  status: true,
});

const unitCodePrefix = z
  .string()
  .trim()
  .min(1)
  .transform((value) => value.toUpperCase())
  .refine((value) => /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(value), {
    message: 'Code prefix must contain only letters, numbers, and hyphens',
  });

const unitGenerationSchema = z
  .object({
    count: z.number().int().min(1).max(100),
    codePrefix: unitCodePrefix,
  })
  .superRefine((generation, context) => {
    validateGeneratedCode(generation.codePrefix, generation.count, context);
  });

const unitProvisioningSchema = z
  .object({
    targetCount: z.number().int().min(1).max(100),
    codePrefix: unitCodePrefix,
  })
  .superRefine((provisioning, context) => {
    validateGeneratedCode(
      provisioning.codePrefix,
      provisioning.targetCount,
      context,
    );
  });

function validateGeneratedCode(
  codePrefix: string,
  count: number,
  context: z.RefinementCtx,
): void {
  const finalCode = `${codePrefix}-${String(count).padStart(2, '0')}`;
  if (finalCode.length > 50) {
    context.addIssue({
      code: 'custom',
      path: ['codePrefix'],
      message: 'Generated unit codes must be at most 50 characters',
    });
  }
}

export class ResourceIdParamsDto extends createZodDto(z.object({ id })) {}

export class CreateAmenityDto extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(100),
    description: optionalDescription(500),
  }),
) {}

export class UpdateAmenityDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      description: optionalDescription(500),
      isActive: z.boolean().optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      {
        message: 'At least one field must be provided',
      },
    ),
) {}

export class ListAmenitiesQueryDto extends createZodDto(
  listQuery.extend({
    isActive: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  }),
) {}

export class AmenityResponseDto extends createZodDto(amenitySchema) {}
export class AmenityListResponseDto extends createZodDto(
  z.object({ data: z.array(amenitySchema), pagination }),
) {}

export class CreateAccommodationTypeDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(1).max(100),
      description: optionalDescription(1000),
      maxGuests: z.number().int().min(1).max(100),
      status: accommodationTypeStatus.default('INACTIVE'),
      amenityIds: z.array(id).max(100).default([]),
      unitGeneration: unitGenerationSchema.optional(),
    })
    .superRefine((data, context) => {
      if (
        data.unitGeneration &&
        `${data.name} ${data.unitGeneration.count}`.length > 100
      ) {
        context.addIssue({
          code: 'custom',
          path: ['unitGeneration', 'count'],
          message: 'Generated unit names must be at most 100 characters',
        });
      }
    }),
) {}

export class UpdateAccommodationTypeDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      description: optionalDescription(1000),
      maxGuests: z.number().int().min(1).max(100).optional(),
      status: accommodationTypeStatus.optional(),
      amenityIds: z.array(id).max(100).optional(),
      unitProvisioning: unitProvisioningSchema.optional(),
      reason: z.string().trim().min(1).max(1000).optional(),
    })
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

export class ListAccommodationTypesQueryDto extends createZodDto(
  listQuery.extend({ status: accommodationTypeStatus.optional() }),
) {}

export class AccommodationTypeResponseDto extends createZodDto(
  accommodationTypeSchema,
) {}
export class CreateAccommodationTypeResponseDto extends createZodDto(
  accommodationTypeSchema.extend({
    generatedUnits: z.array(generatedAccommodationUnitSchema),
  }),
) {}
export class UpdateAccommodationTypeResponseDto extends createZodDto(
  accommodationTypeSchema.extend({
    generatedUnits: z.array(generatedAccommodationUnitSchema),
  }),
) {}
export class AccommodationTypeListResponseDto extends createZodDto(
  z.object({ data: z.array(accommodationTypeSchema), pagination }),
) {}
export class PublicAccommodationTypeListResponseDto extends createZodDto(
  z.object({ data: z.array(accommodationTypeSchema) }),
) {}

export class CreateAccommodationUnitDto extends createZodDto(
  z.object({
    accommodationTypeId: id,
    code: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .transform((value) => value.toUpperCase()),
    name: z.string().trim().min(1).max(100),
    description: optionalDescription(1000),
    status: accommodationUnitStatus.default('ACTIVE'),
  }),
) {}

export class UpdateAccommodationUnitDto extends createZodDto(
  z
    .object({
      accommodationTypeId: id.optional(),
      code: z
        .string()
        .trim()
        .min(1)
        .max(50)
        .transform((value) => value.toUpperCase())
        .optional(),
      name: z.string().trim().min(1).max(100).optional(),
      description: optionalDescription(1000),
      status: accommodationUnitStatus.optional(),
      reason: z.string().trim().min(1).max(1000).optional(),
    })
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

export class ListAccommodationUnitsQueryDto extends createZodDto(
  listQuery.extend({
    accommodationTypeId: id.optional(),
    status: accommodationUnitStatus.optional(),
  }),
) {}

export class AccommodationUnitResponseDto extends createZodDto(
  accommodationUnitSchema,
) {}
export class AccommodationUnitBookingsResponseDto extends createZodDto(
  z.object({ data: z.array(accommodationUnitBookingSchema) }),
) {}
export class AccommodationUnitListResponseDto extends createZodDto(
  z.object({ data: z.array(accommodationUnitSchema), pagination }),
) {}
