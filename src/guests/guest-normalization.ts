import { z } from 'zod';

const normalizedGuestPhoneSchema = z
  .string()
  .min(7)
  .max(16)
  .regex(/^\+?\d{7,15}$/, 'Use a valid phone number with 7 to 15 digits');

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
