import { validateBootstrapEnvironment } from './bootstrap-environment.schema';

describe('validateBootstrapEnvironment', () => {
  const validEnvironment = {
    DIRECT_URL: 'postgresql://user:password@example.neon.tech/database',
    BOOTSTRAP_ADMIN_EMAIL: 'Owner@Example.com',
    BOOTSTRAP_ADMIN_PASSWORD: 'a-secure-password',
    BOOTSTRAP_ADMIN_FIRST_NAME: 'Resort',
    BOOTSTRAP_ADMIN_LAST_NAME: 'Owner',
  };

  it('normalizes the bootstrap administrator details', () => {
    const environment = validateBootstrapEnvironment(validEnvironment);

    expect(environment.BOOTSTRAP_ADMIN_EMAIL).toBe('owner@example.com');
    expect(environment.BOOTSTRAP_ADMIN_FIRST_NAME).toBe('Resort');
  });

  it('rejects a short bootstrap password', () => {
    expect(() =>
      validateBootstrapEnvironment({
        ...validEnvironment,
        BOOTSTRAP_ADMIN_PASSWORD: 'too-short',
      }),
    ).toThrow('Invalid bootstrap configuration');
  });
});
