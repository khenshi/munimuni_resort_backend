import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';
import { createDatabaseAdapter } from './database-adapter';

jest.mock('@prisma/adapter-neon', () => ({ PrismaNeon: jest.fn() }));
jest.mock('@prisma/adapter-pg', () => ({ PrismaPg: jest.fn() }));

describe('createDatabaseAdapter', () => {
  const connectionString = 'postgresql://user:password@localhost:5432/munimuni';

  beforeEach(() => jest.clearAllMocks());

  it.each([undefined, 'neon'])('retains Neon for provider %j', (provider) => {
    createDatabaseAdapter(connectionString, provider);

    expect(PrismaNeon).toHaveBeenCalledWith({ connectionString });
    expect(PrismaPg).not.toHaveBeenCalled();
  });

  it('uses a bounded standard PostgreSQL connection without constructing Neon', () => {
    createDatabaseAdapter(connectionString, 'postgres');

    expect(PrismaPg).toHaveBeenCalledWith({
      connectionString,
      connectionTimeoutMillis: 5000,
    });
    expect(PrismaNeon).not.toHaveBeenCalled();
  });

  it.each(['', 'sqlite', 'POSTGRES', null])(
    'rejects unsupported provider %j before creating either adapter',
    (provider) => {
      expect(() => createDatabaseAdapter(connectionString, provider)).toThrow();
      expect(PrismaNeon).not.toHaveBeenCalled();
      expect(PrismaPg).not.toHaveBeenCalled();
    },
  );

  it('propagates a PostgreSQL adapter failure without falling back to Neon', () => {
    jest.mocked(PrismaPg).mockImplementationOnce(() => {
      throw new Error('adapter unavailable');
    });

    expect(() => createDatabaseAdapter(connectionString, 'postgres')).toThrow(
      'adapter unavailable',
    );
    expect(PrismaNeon).not.toHaveBeenCalled();
  });
});
