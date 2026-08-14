import { ForbiddenException } from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from './audit.service';

const actor: AccessTokenPayload = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access',
  role: 'SUPERADMIN',
  permissions: ['audit:read'],
  mustChangePassword: false,
};

describe('AuditService', () => {
  const database = {
    auditLog: {
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const service = new AuditService(database as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    database.$transaction.mockImplementation((operations: unknown[]) =>
      Promise.all(operations),
    );
  });

  it('rejects non-superadmins even if their token contains audit permission', async () => {
    await expect(
      service.findAll({ ...actor, role: 'ADMIN' }, { page: 1, limit: 20 }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(database.auditLog.findMany).not.toHaveBeenCalled();
  });

  it('returns newest-first paginated audit records', async () => {
    database.auditLog.findMany.mockResolvedValue([
      {
        id: '5acaf02e-6d79-43ad-be2e-73438ec81da7',
        actor: {
          id: actor.sub,
          email: 'admin@example.com',
          firstName: 'Test',
          lastName: 'Admin',
        },
        action: 'USER_CREATED',
        targetType: 'USER',
        targetId: '86d38a39-43c0-4214-a936-74c80377af1a',
        details: { after: { role: 'MANAGER' } },
        ipAddress: '127.0.0.1',
        userAgent: 'test',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);
    database.auditLog.count.mockResolvedValue(1);

    const result = await service.findAll(actor, {
      page: 1,
      limit: 20,
      action: 'USER_CREATED',
    });

    expect(result.pagination.total).toBe(1);
    expect(result.data[0]?.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(database.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
  });
});
