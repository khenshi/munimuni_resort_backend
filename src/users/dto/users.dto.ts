import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const roleKeySchema = z.enum([
  'SUPERADMIN',
  'ADMIN',
  'MANAGER',
  'FRONT_DESK',
  'HOUSEKEEPING',
  'HR',
  'FINANCE',
  'STAFF',
]);

const userResponseSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  firstName: z.string(),
  lastName: z.string(),
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  mustChangePassword: z.boolean(),
  role: roleKeySchema,
  lastLoginAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export class CreateUserDto extends createZodDto(
  z.object({
    email: z.email().transform((email) => email.toLowerCase()),
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    role: roleKeySchema,
    temporaryPassword: z.string().min(12).max(128),
  }),
) {}

export class UpdateUserDto extends createZodDto(
  z
    .object({
      email: z
        .email()
        .transform((email) => email.toLowerCase())
        .optional(),
      firstName: z.string().trim().min(1).max(100).optional(),
      lastName: z.string().trim().min(1).max(100).optional(),
      role: roleKeySchema.optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      {
        message: 'At least one field must be provided',
      },
    ),
) {}

export class UpdateUserStatusDto extends createZodDto(
  z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }),
) {}

export class ResetUserPasswordDto extends createZodDto(
  z.object({ temporaryPassword: z.string().min(12).max(128) }),
) {}

export class UserIdParamsDto extends createZodDto(z.object({ id: z.uuid() })) {}

export class ListUsersQueryDto extends createZodDto(
  z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().min(1).max(200).optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    role: roleKeySchema.optional(),
  }),
) {}

export class UserResponseDto extends createZodDto(userResponseSchema) {}

export class UserListResponseDto extends createZodDto(
  z.object({
    data: z.array(userResponseSchema),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}
