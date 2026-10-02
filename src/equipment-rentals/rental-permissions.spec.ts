import { permissions, roles } from '../../prisma/identity-definitions';

describe('Rental permission defaults', () => {
  it.each(['SUPERADMIN', 'ADMIN', 'MANAGER', 'FRONT_DESK'])(
    'allows %s to read, issue, return and take rental payments',
    (key) => {
      const role = roles.find((value) => value.key === key);
      expect(role?.permissions).toEqual(
        expect.arrayContaining([
          'rentals:read',
          'rentals:issue',
          'rentals:return',
          'rentals:payments',
        ]),
      );
    },
  );
  it('reserves extra charges and financial corrections for management', () => {
    expect(
      roles.find((value) => value.key === 'FRONT_DESK')?.permissions,
    ).not.toContain('rentals:charges');
    expect(
      roles.find((value) => value.key === 'FRONT_DESK')?.permissions,
    ).not.toContain('rentals:void-payment');
    for (const key of ['SUPERADMIN', 'ADMIN', 'MANAGER']) {
      expect(roles.find((value) => value.key === key)?.permissions).toEqual(
        expect.arrayContaining(['rentals:charges', 'rentals:void-payment']),
      );
    }
    expect(new Set(permissions.map((value) => value.key)).size).toBe(
      permissions.length,
    );
  });
});
