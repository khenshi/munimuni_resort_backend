import { z } from 'zod';

export const emailProviderSchema = z
  .enum(['resend', 'disabled'])
  .default('resend');

export type EmailProvider = z.infer<typeof emailProviderSchema>;
