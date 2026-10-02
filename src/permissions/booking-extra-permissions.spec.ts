import { permissions, roles } from '../../prisma/identity-definitions';

const keys = [
  'booking-extras:read',
  'booking-extras:create',
  'booking-extras:update',
];

describe('booking extra permissions', () => {
  it('defines the catalog permission keys', () => {
    expect(permissions.map(({ key }) => key)).toEqual(
      expect.arrayContaining(keys),
    );
  });

  it.each(['SUPERADMIN', 'ADMIN', 'MANAGER'])(
    'grants catalog management to %s',
    (roleKey) => {
      const role = roles.find(({ key }) => key === roleKey);
      expect(role?.permissions).toEqual(expect.arrayContaining(keys));
    },
  );

  it('grants front desk read-only access', () => {
    const role = roles.find(({ key }) => key === 'FRONT_DESK');
    expect(role?.permissions).toContain('booking-extras:read');
    expect(role?.permissions).not.toContain('booking-extras:update');
  });
});
