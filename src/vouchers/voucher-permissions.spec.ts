import { permissions, roles } from '../../prisma/identity-definitions';

describe('voucher permissions', () => {
  const keys = ['vouchers:read', 'vouchers:create', 'vouchers:update'];

  it('registers unique voucher permissions', () => {
    for (const key of keys)
      expect(
        permissions.filter((permission) => permission.key === key),
      ).toHaveLength(1);
  });

  it('allows management roles to govern vouchers and front desk to read them', () => {
    for (const roleKey of ['SUPERADMIN', 'ADMIN', 'MANAGER']) {
      const role = roles.find((item) => item.key === roleKey)!;
      expect(role.permissions).toEqual(expect.arrayContaining(keys));
    }
    const frontDesk = roles.find((item) => item.key === 'FRONT_DESK')!;
    expect(frontDesk.permissions).toContain('vouchers:read');
    expect(frontDesk.permissions).not.toContain('vouchers:create');
    expect(frontDesk.permissions).not.toContain('vouchers:update');
  });
});
