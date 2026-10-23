import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { isSupportedMediaUrl } from './media-url';

export const mediaImageResponseSchema = z.object({
  id: z.uuid(),
  url: z.url().refine(isSupportedMediaUrl, {
    message: 'Image URL must use HTTPS or HTTP on a loopback host',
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
