import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import type { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RolesService } from './roles.service';

const actor: AccessTokenPayload = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access',
  role: 'SUPERADMIN',
  permissions: ['roles:update'],
  mustChangePassword: false,
};

const role = {
  id: '5acaf02e-6d79-43ad-be2e-73438ec81da7',
  key: 'MANAGER',
  name: 'Manager',
  description: 'Resort management operations',
  rolePermissions: [{ permission: { key: 'users:read' } }],
};

describe('RolesService', () => {
  let revokedSessionsInput:
    | {
        where: { user: { roleId: string }; revokedAt: null };
        data: { revokedAt: Date };
      }
    | undefined;
  const database = {
    role: { findUnique: jest.fn(), findMany: jest.fn() },
    permission: { findMany: jest.fn() },
    rolePermission: { deleteMany: jest.fn(), createMany: jest.fn() },
    authSession: {
      updateMany: jest.fn((input: typeof revokedSessionsInput) => {
        revokedSessionsInput = input;
        return Promise.resolve({ count: 2 });
      }),
    },
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn() };
  const service = new RolesService(
    database as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    revokedSessionsInput = undefined;
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
  });

  it('allows only superadmins to assign permissions', async () => {
    await expect(
      service.updatePermissions(
        { ...actor, role: 'ADMIN' },
        'MANAGER',
        { permissions: ['users:read'] },
        {},
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('rejects permission keys outside the catalog', async () => {
    database.role.findUnique.mockResolvedValue(role);
    database.permission.findMany.mockResolvedValue([]);

    await expect(
      service.updatePermissions(
        actor,
        'MANAGER',
        { permissions: ['unknown:permission'] },
        {},
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(database.rolePermission.deleteMany).not.toHaveBeenCalled();
  });

  it('replaces permissions, revokes sessions, and audits atomically', async () => {
    database.role.findUnique.mockResolvedValue(role);
    database.permission.findMany.mockResolvedValue([
      { id: 'e88dbbfc-820e-4b50-af8a-a765c517c5c9', key: 'roles:read' },
      { id: '0bc3c108-ed3e-43ca-8cc6-b102567df140', key: 'users:read' },
    ]);
    audit.record.mockResolvedValue(undefined);

    const result = await service.updatePermissions(
      actor,
      'MANAGER',
      { permissions: ['users:read', 'roles:read'] },
      { ipAddress: '127.0.0.1' },
    );

    expect(result.permissions).toEqual(['roles:read', 'users:read']);
    expect(database.rolePermission.deleteMany).toHaveBeenCalledWith({
      where: { roleId: role.id },
    });
    expect(revokedSessionsInput?.where).toEqual({
      user: { roleId: role.id },
      revokedAt: null,
    });
    expect(revokedSessionsInput?.data.revokedAt).toBeInstanceOf(Date);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ROLE_PERMISSIONS_UPDATED',
        targetType: 'ROLE',
        targetId: role.id,
      }),
      database,
    );
  });
});
