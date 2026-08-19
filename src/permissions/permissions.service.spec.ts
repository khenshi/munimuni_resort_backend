import { ForbiddenException } from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from './permissions.service';

const actor: AccessTokenPayload = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access',
  role: 'SUPERADMIN',
  permissions: ['permissions:read'],
  mustChangePassword: false,
};

describe('PermissionsService', () => {
  const database = { permission: { findMany: jest.fn() } };
  const service = new PermissionsService(database as unknown as PrismaService);

  beforeEach(() => jest.clearAllMocks());

  it('allows only superadmins to view the catalog', async () => {
    await expect(
      service.findAll({ ...actor, role: 'ADMIN' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(database.permission.findMany).not.toHaveBeenCalled();
  });

  it('returns permissions ordered by key', async () => {
    database.permission.findMany.mockResolvedValue([
      { key: 'roles:read', description: 'View roles' },
    ]);

    await expect(service.findAll(actor)).resolves.toEqual([
      { key: 'roles:read', description: 'View roles' },
    ]);
    expect(database.permission.findMany).toHaveBeenCalledWith({
      select: { key: true, description: true },
      orderBy: { key: 'asc' },
    });
  });
});
