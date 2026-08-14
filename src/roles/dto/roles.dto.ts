import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { roleKeySchema } from '../../users/dto/users.dto';

export class RoleListResponseDto extends createZodDto(
  z.array(
    z.object({
      key: roleKeySchema,
      name: z.string(),
      description: z.string().nullable(),
      permissions: z.array(z.string()),
    }),
  ),
) {}
