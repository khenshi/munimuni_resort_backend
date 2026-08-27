import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { mediaImageResponseSchema } from '../../media/media.dto';

const altText = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim().length === 0 ? null : value,
  z.string().trim().max(200).nullable().optional(),
);

const multipartBoolean = z.union([
  z.boolean(),
  z.enum(['true', 'false']).transform((value) => value === 'true'),
]);

export class UploadAccommodationTypeImageDto extends createZodDto(
  z.object({
    altText,
    isCover: multipartBoolean.optional(),
  }),
) {}

export class AccommodationTypeImageParamsDto extends createZodDto(
  z.object({
    id: z.uuid(),
    imageId: z.uuid(),
  }),
) {}

export class ReorderAccommodationTypeImagesDto extends createZodDto(
  z.object({
    imageIds: z
      .array(z.uuid())
      .max(10)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: 'Each image ID must appear exactly once',
      }),
  }),
) {}

export class UpdateAccommodationTypeImageDto extends createZodDto(
  z
    .object({
      altText,
      isCover: z.boolean().optional(),
    })
    .refine(
      (data) => data.altText !== undefined || data.isCover !== undefined,
      { message: 'At least one field must be provided' },
    ),
) {}

export class AccommodationTypeImageListResponseDto extends createZodDto(
  z.object({ images: z.array(mediaImageResponseSchema) }),
) {}
