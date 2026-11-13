import { z } from 'zod';

const normalizedGuestPhoneSchema = z
  .string()
  .min(7)
  .max(16)
  .regex(
    /^(?:09\d{9}|\+639\d{9}|0[2-8]\d{8}|\+63[2-8]\d{8})$/,
    'Use a valid Philippine phone number',
  );

export const guestPhoneInputSchema = z
  .string()
  .trim()
  .min(7)
  .max(30)
  .transform((value, context) => {
    if (!/^\+?[\d\s().-]+$/.test(value)) {
      context.addIssue({
        code: 'custom',
        message: 'Phone number contains unsupported characters',
      });
      return z.NEVER;
    }

    const hasLeadingPlus = value.startsWith('+');
    const digits = value.replace(/\D/g, '');
    return `${hasLeadingPlus ? '+' : ''}${digits}`;
  })
  .pipe(normalizedGuestPhoneSchema);
