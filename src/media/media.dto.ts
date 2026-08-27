import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const mediaImageResponseSchema = z.object({
  id: z.uuid(),
  url: z.url().refine((value) => value.startsWith('https://'), {
    message: 'Image URL must use HTTPS',
  }),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.string().min(1),
  altText: z.string().nullable(),
  position: z.number().int().nonnegative(),
  isCover: z.boolean(),
});

export class MediaImageResponseDto extends createZodDto(
  mediaImageResponseSchema,
) {}
