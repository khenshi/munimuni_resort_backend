import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class PermissionListResponseDto extends createZodDto(
  z.array(
    z.object({
      key: z.string(),
      description: z.string(),
    }),
  ),
) {}
