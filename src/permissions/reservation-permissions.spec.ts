import { permissions, roles } from '../../prisma/identity-definitions';

describe('default reservation creation permission', () => {
  it('publishes reservations:create and grants it to operational roles', () => {
    expect(permissions.map(({ key }) => key)).toContain('reservations:create');

    for (const roleKey of [
      'SUPERADMIN',
      'ADMIN',
      'MANAGER',
      'FRONT_DESK',
    ] as const) {
      expect(roles.find(({ key }) => key === roleKey)?.permissions).toContain(
        'reservations:create',
      );
    }
  });
});
