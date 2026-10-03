import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const recoveryEmail = z
  .email()
  .max(320)
  .transform((email) => email.toLowerCase());

export class ForgotPasswordDto extends createZodDto(
  z.object({ email: recoveryEmail }).strict(),
) {}
export class ForgotPasswordResponseDto extends createZodDto(
  z.object({ message: z.string() }),
) {}
export class VerifyPasswordResetOtpDto extends createZodDto(
  z.object({ email: recoveryEmail, otp: z.string().regex(/^\d{6}$/) }).strict(),
) {}
export class PasswordResetTokenResponseDto extends createZodDto(
  z.object({ resetToken: z.string(), expiresAt: z.iso.datetime() }),
) {}
export class ResetPasswordDto extends createZodDto(
  z
    .object({
      resetToken: z.string().regex(/^[a-f0-9]{64}$/),
      newPassword: z.string().min(12).max(128),
    })
    .strict(),
) {}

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

export class UpdateOwnProfileDto extends createZodDto(
  z
    .object({
      firstName: z.string().trim().min(1).max(100).optional(),
      lastName: z.string().trim().min(1).max(100).optional(),
    })
    .refine(
      (data) => data.firstName !== undefined || data.lastName !== undefined,
      {
        message: 'At least one profile field must be provided',
      },
    ),
) {}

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
