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
const accommodationUnitSchema = z.object({
  id,
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: accommodationUnitStatus,
  accommodationType: accommodationTypeSummarySchema,
  images: z.array(mediaImageResponseSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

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
  z.object({
    name: z.string().trim().min(1).max(100),
    description: optionalDescription(1000),
    maxGuests: z.number().int().min(1).max(100),
    status: accommodationTypeStatus.default('INACTIVE'),
    amenityIds: z.array(id).max(100).default([]),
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
export class AccommodationUnitListResponseDto extends createZodDto(
  z.object({ data: z.array(accommodationUnitSchema), pagination }),
) {}
