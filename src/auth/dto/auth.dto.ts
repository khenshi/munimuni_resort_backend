import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const userSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  firstName: z.string(),
  lastName: z.string(),
  role: z.string(),
  permissions: z.array(z.string()),
  mustChangePassword: z.boolean(),
});

export class LoginDto extends createZodDto(
  z.object({
    email: z.email().transform((email) => email.toLowerCase()),
    password: z.string().min(1).max(128),
  }),
) {}

export class AuthResponseDto extends createZodDto(
  z.object({
    accessToken: z.string(),
    tokenType: z.literal('Bearer'),
    expiresIn: z.number().int().positive(),
    user: userSchema,
  }),
) {}

export class CurrentUserDto extends createZodDto(userSchema) {}

export class ChangePasswordDto extends createZodDto(
  z
    .object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(12).max(128),
    })
    .refine((data) => data.currentPassword !== data.newPassword, {
      message: 'New password must be different from the current password',
      path: ['newPassword'],
    }),
) {}
