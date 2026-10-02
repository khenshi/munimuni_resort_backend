import { permissions, roles } from '../../prisma/identity-definitions';

const paymentPermissions = [
  'payments:read',
  'payments:create',
  'payments:void',
  'payments:refund',
  'payments:review',
] as const;

describe('default payment permissions', () => {
  it('publishes every payment permission in the catalog', () => {
    const keys = permissions.map(({ key }) => key);

    expect(keys).toEqual(expect.arrayContaining(paymentPermissions));
  });

  it.each(['SUPERADMIN', 'ADMIN', 'MANAGER'] as const)(
    'grants full payment authority to %s',
    (roleKey) => {
      const role = roles.find(({ key }) => key === roleKey);

      expect(role?.permissions).toEqual(
        expect.arrayContaining(paymentPermissions),
      );
    },
  );

  it('limits Front Desk to reading and recording payments', () => {
    const frontDesk = roles.find(({ key }) => key === 'FRONT_DESK');

    expect(frontDesk?.permissions).toEqual(
      expect.arrayContaining(['payments:read', 'payments:create']),
    );
    expect(frontDesk?.permissions).not.toContain('payments:void');
    expect(frontDesk?.permissions).not.toContain('payments:refund');
    expect(frontDesk?.permissions).not.toContain('payments:review');
  });
});
