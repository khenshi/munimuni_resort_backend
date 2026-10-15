import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { roleKeySchema } from '../../users/dto/users.dto';

const roleResponseSchema = z.object({
  key: roleKeySchema,
  name: z.string(),
  description: z.string().nullable(),
  permissions: z.array(z.string()),
});

export class RoleKeyParamsDto extends createZodDto(
  z.object({
    key: z.enum([
      'ADMIN',
      'MANAGER',
      'FRONT_DESK',
      'HOUSEKEEPING',
      'HR',
      'FINANCE',
      'STAFF',
    ]),
  }),
) {}

export class UpdateRolePermissionsDto extends createZodDto(
  z.object({
    permissions: z
      .array(z.string().trim().min(1).max(100))
      .max(100)
      .refine((keys) => new Set(keys).size === keys.length, {
        message: 'Permission keys must be unique',
      }),
  }),
) {}

export class RoleResponseDto extends createZodDto(roleResponseSchema) {}

export class RoleListResponseDto extends createZodDto(
  z.array(roleResponseSchema),
) {}
