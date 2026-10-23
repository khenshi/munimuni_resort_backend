import { databaseProviderSchema } from './database-provider.schema';

describe('databaseProviderSchema', () => {
  it('retains Neon when no provider is configured', () => {
    expect(databaseProviderSchema.parse(undefined)).toBe('neon');
  });

  it.each(['neon', 'postgres'])(
    'accepts the explicit %s provider',
    (provider) => {
      expect(databaseProviderSchema.parse(provider)).toBe(provider);
    },
  );

  it.each(['', ' ', 'POSTGRES', 'sqlite', null, false])(
    'rejects an unsupported provider %j',
    (provider) => {
      expect(databaseProviderSchema.safeParse(provider).success).toBe(false);
    },
  );
});
