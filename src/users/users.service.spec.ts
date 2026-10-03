import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { AccessTokenPayload } from '../auth/auth.types';
import { PasswordService } from '../auth/services/password.service';
import { AuditService } from '../audit/audit.service';
import { UserStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

const admin: AccessTokenPayload = {
  sub: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
  type: 'access',
  role: 'ADMIN',
  permissions: [],
  mustChangePassword: false,
};

const superadmin = { ...admin, role: 'SUPERADMIN' };
const context = { ipAddress: '127.0.0.1', userAgent: 'test' };
const target = {
  id: '86d38a39-43c0-4214-a936-74c80377af1a',
  email: 'staff@example.com',
  firstName: 'Staff',
  lastName: 'Member',
  status: UserStatus.ACTIVE,
  mustChangePassword: false,
  role: { key: 'MANAGER' },
  lastLoginAt: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('UsersService', () => {
  let advisoryLockQuery: string | undefined;
  let revokedSessionInput:
    | {
        where: { userId: string; revokedAt: null };
        data: { revokedAt: Date };
      }
    | undefined;
  const database = {
    passwordRecovery: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    role: { findUnique: jest.fn() },
    staffProfile: { findUnique: jest.fn() },
    user: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    authSession: {
      updateMany: jest.fn((input: typeof revokedSessionInput) => {
        revokedSessionInput = input;
        return Promise.resolve({ count: 1 });
      }),
    },
    $queryRaw: jest.fn((query: TemplateStringsArray) => {
      advisoryLockQuery = query.join('');
      return Promise.resolve([{ lock: '' }]);
    }),
    $transaction: jest.fn(),
  };
  const passwords = { hash: jest.fn() };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new UsersService(
    database as unknown as PrismaService,
    passwords as unknown as PasswordService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    advisoryLockQuery = undefined;
    revokedSessionInput = undefined;
    database.$transaction.mockImplementation(
      (operation: (transaction: typeof database) => unknown) =>
        Promise.resolve(operation(database)),
    );
  });

  it('prevents admins from creating another administrator', async () => {
    await expect(
      service.create(
        admin,
        {
          email: 'other-admin@example.com',
          firstName: 'Other',
          lastName: 'Admin',
          role: 'ADMIN',
          temporaryPassword: 'temporary-password',
        },
        context,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(passwords.hash).not.toHaveBeenCalled();
    expect(database.user.create).not.toHaveBeenCalled();
  });

  it('revokes active sessions when an account is suspended', async () => {
    database.user.findFirst.mockResolvedValue(target);
    database.user.update.mockResolvedValue({
      ...target,
      status: UserStatus.SUSPENDED,
    });

    const result = await service.updateStatus(
      superadmin,
      target.id,
      { status: UserStatus.SUSPENDED },
      context,
    );

    expect(result.status).toBe(UserStatus.SUSPENDED);
    expect(database.passwordRecovery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: target.id } }),
    );
    expect(advisoryLockQuery).toContain(
      'pg_advisory_xact_lock(20260814)::text',
    );
    expect(revokedSessionInput?.where).toEqual({
      userId: target.id,
      revokedAt: null,
    });
    expect(revokedSessionInput?.data.revokedAt).toBeInstanceOf(Date);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'USER_STATUS_CHANGED',
        targetId: target.id,
      }),
      database,
    );
  });

  it('keeps the final active superadmin active', async () => {
    database.user.findFirst.mockResolvedValue({
      ...target,
      role: { key: 'SUPERADMIN' },
    });
    database.user.count.mockResolvedValue(1);

    await expect(
      service.updateStatus(
        superadmin,
        target.id,
        { status: UserStatus.SUSPENDED },
        context,
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(database.user.update).not.toHaveBeenCalled();
  });
  it('requires rehiring before a linked ended employee can regain account access', async () => {
    database.user.findFirst.mockResolvedValue({
      ...target,
      status: UserStatus.SUSPENDED,
    });
    database.staffProfile.findUnique.mockResolvedValue({ status: 'ENDED' });
    await expect(
      service.updateStatus(
        superadmin,
        target.id,
        { status: UserStatus.ACTIVE },
        context,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.user.update).not.toHaveBeenCalled();
  });
  it('allows explicit account reactivation after rehiring', async () => {
    database.user.findFirst.mockResolvedValue({
      ...target,
      status: UserStatus.SUSPENDED,
    });
    database.staffProfile.findUnique.mockResolvedValue({ status: 'ACTIVE' });
    database.user.update.mockResolvedValue(target);
    await expect(
      service.updateStatus(
        superadmin,
        target.id,
        { status: UserStatus.ACTIVE },
        context,
      ),
    ).resolves.toEqual(expect.objectContaining({ status: UserStatus.ACTIVE }));
  });
  it('invalidates recovery when an administrator changes the account email', async () => {
    database.user.findFirst.mockResolvedValue(target);
    database.user.update.mockResolvedValue({
      ...target,
      email: 'replacement@example.com',
    });
    await service.update(
      superadmin,
      target.id,
      { email: 'replacement@example.com' },
      context,
    );
    expect(database.passwordRecovery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: target.id } }),
    );
  });

  it('invalidates recovery during an administrator temporary-password reset', async () => {
    database.user.findFirst.mockResolvedValue(target);
    passwords.hash.mockResolvedValue('temporary-hash');
    await service.resetPassword(
      superadmin,
      target.id,
      { temporaryPassword: 'a-temporary-password' },
      context,
    );
    expect(database.passwordRecovery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: target.id } }),
    );
  });
});
