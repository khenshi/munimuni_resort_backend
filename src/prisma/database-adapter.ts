import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';
import { databaseProviderSchema } from '../config/database-provider.schema';

export function createDatabaseAdapter(
  connectionString: string,
  configuredProvider?: unknown,
): PrismaNeon | PrismaPg {
  const provider = databaseProviderSchema.parse(configuredProvider);

  if (provider === 'postgres') {
    return new PrismaPg({ connectionString, connectionTimeoutMillis: 5000 });
  }

  return new PrismaNeon({ connectionString });
}
