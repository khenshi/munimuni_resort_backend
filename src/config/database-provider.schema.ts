import { z } from 'zod';

export const databaseProviderSchema = z
  .enum(['neon', 'postgres'])
  .default('neon');

export type DatabaseProvider = z.infer<typeof databaseProviderSchema>;
