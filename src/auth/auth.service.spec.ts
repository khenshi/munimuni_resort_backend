import { UnauthorizedException } from '@nestjs/common';
import { UserStatus } from '../generated/prisma/enums';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { TokenService } from './services/token.service';

const user = {
  id: 'a397bdf8-32ec-4d98-a6a8-48d93564934c',
  email: 'admin@example.com',
  passwordHash: 'password-hash',
  firstName: 'Test',
  lastName: 'Admin',
  status: UserStatus.ACTIVE,
  mustChangePassword: false,
  role: {
    key: 'ADMIN',
    rolePermissions: [{ permission: { key: 'users:read' } }],
  },
};

describe('AuthService', () => {
  let createdSessionInput: unknown;
  const database = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    passwordRecovery: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    authSession: {
      create: jest.fn((input: unknown) => {
        createdSessionInput = input;
        return Promise.resolve({});
      }),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const passwords = {
    verify: jest.fn(),
    hash: jest.fn(),
  };
  const tokens = {
    signAccessToken: jest.fn(),
    signRefreshToken: jest.fn(),
    verifyRefreshToken: jest.fn(),
    hashRefreshToken: jest.fn((token: string) => `hash:${token}`),
    accessTokenTtl: 900,
    refreshTokenTtl: 604_800,
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new AuthService(
    database as unknown as PrismaService,
    passwords,
    tokens as unknown as TokenService,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    createdSessionInput = undefined;
    database.$transaction.mockImplementation(
      async (operation: unknown): Promise<unknown> => {
        if (typeof operation === 'function') {
          return (operation as (transaction: typeof database) => unknown)(
            database,
          );
        }
        return Promise.all(operation as Promise<unknown>[]);
      },
    );
  });

  it('creates a separate refresh session after successful login', async () => {
    database.user.findUnique.mockResolvedValue(user);
    database.user.update.mockResolvedValue(user);
    passwords.verify.mockResolvedValue(true);
    tokens.signRefreshToken.mockResolvedValue('refresh-token');
    tokens.signAccessToken.mockResolvedValue('access-token');

    const result = await service.login(
      { email: user.email, password: 'valid-password' },
      { ipAddress: '127.0.0.1', userAgent: 'test' },
    );

    expect(result.response.accessToken).toBe('access-token');
    const createSession = createdSessionInput as {
      data: { userId: string; refreshTokenHash: string };
    };
    expect(createSession.data.userId).toBe(user.id);
    expect(createSession.data.refreshTokenHash).toBe('hash:refresh-token');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: user.id,
        action: 'AUTH_LOGIN_SUCCEEDED',
      }),
      database,
    );
  });

  it('audits a failed login without recording the submitted password', async () => {
    database.user.findUnique.mockResolvedValue(null);
    passwords.verify.mockResolvedValue(false);

    await expect(
      service.login(
        { email: 'unknown@example.com', password: 'secret-password' },
        { ipAddress: '127.0.0.1' },
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(audit.record).toHaveBeenCalledWith({
      action: 'AUTH_LOGIN_FAILED',
      targetType: 'USER',
      details: { email: 'unknown@example.com' },
      context: { ipAddress: '127.0.0.1' },
    });
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      'secret-password',
    );
  });

  it('revokes a session when a rotated refresh token is reused', async () => {
    tokens.verifyRefreshToken.mockResolvedValue({
      sub: user.id,
      sid: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
      type: 'refresh',
    });
    tokens.signRefreshToken.mockResolvedValue('replacement-token');
    database.user.findUnique.mockResolvedValue(user);
    const updateInputs: unknown[] = [];
    database.authSession.updateMany
      .mockImplementationOnce((input: unknown) => {
        updateInputs.push(input);
        return Promise.resolve({ count: 0 });
      })
      .mockImplementationOnce((input: unknown) => {
        updateInputs.push(input);
        return Promise.resolve({ count: 1 });
      });

    await expect(service.refresh('used-refresh-token')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    const revokeInput = updateInputs[1] as {
      where: {
        id: string;
        userId: string;
        revokedAt: null;
      };
      data: { revokedAt: unknown };
    };
    expect(revokeInput).toMatchObject({
      where: {
        id: 'd629857b-f83f-4a26-83c4-8da9ca947dc2',
        userId: user.id,
        revokedAt: null,
      },
    });
    expect(revokeInput.data.revokedAt).toBeInstanceOf(Date);
  });

  it('updates and audits the current user profile', async () => {
    database.user.findUnique.mockResolvedValue({ status: UserStatus.ACTIVE });
    database.user.update.mockResolvedValue({
      ...user,
      firstName: 'Updated',
    });

    const result = await service.updateOwnProfile(
      user.id,
      { firstName: 'Updated' },
      { ipAddress: '127.0.0.1', userAgent: 'test' },
    );

    expect(database.user.update).toHaveBeenCalledWith({
      where: { id: user.id },
      data: { firstName: 'Updated', lastName: undefined },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        firstName: true,
        lastName: true,
        status: true,
        mustChangePassword: true,
        role: {
          select: {
            key: true,
            rolePermissions: {
              select: { permission: { select: { key: true } } },
            },
          },
        },
      },
    });
    expect(audit.record).toHaveBeenCalledWith(
      {
        actorUserId: user.id,
        action: 'USER_PROFILE_UPDATED',
        targetType: 'USER',
        targetId: user.id,
        details: { fieldsUpdated: ['firstName'] },
        context: { ipAddress: '127.0.0.1', userAgent: 'test' },
      },
      database,
    );
    expect(result.firstName).toBe('Updated');
  });
  it('rejects a login if the password changes before its account lock is acquired', async () => {
    database.user.findUnique
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce({ ...user, passwordHash: 'replacement-hash' });
    passwords.verify.mockResolvedValue(true);
    tokens.signRefreshToken.mockResolvedValue('refresh-token');
    await expect(
      service.login({ email: user.email, password: 'old-password' }, {}),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.authSession.create).not.toHaveBeenCalled();
  });

  it('rechecks status and credentials before changing an authenticated password', async () => {
    database.user.findUnique
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce({ ...user, status: UserStatus.SUSPENDED });
    passwords.verify.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    passwords.hash.mockResolvedValue('new-hash');
    await expect(
      service.changePassword(
        user.id,
        {
          currentPassword: 'old-password',
          newPassword: 'a-new-secure-password',
        },
        {},
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.user.update).not.toHaveBeenCalled();
  });

  it('invalidates recovery credentials when changing an authenticated password', async () => {
    database.user.findUnique.mockResolvedValue(user);
    passwords.verify.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    passwords.hash.mockResolvedValue('new-hash');
    await service.changePassword(
      user.id,
      { currentPassword: 'old-password', newPassword: 'a-new-secure-password' },
      {},
    );
    expect(database.passwordRecovery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id },
        data: expect.objectContaining({
          otpHash: null,
          resetTokenHash: null,
        }) as unknown,
      }),
    );
  });
  it('locks the account before logout updates its session rows', async () => {
    tokens.verifyRefreshToken.mockResolvedValue({
      sub: user.id,
      sid: 'session-id',
      type: 'refresh',
    });
    database.authSession.updateMany.mockResolvedValue({ count: 1 });
    await service.logout('refresh-token', {});
    expect(database.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      database.authSession.updateMany.mock.invocationCallOrder[0],
    );
  });

  it('locks the account before logout-all updates session rows', async () => {
    database.authSession.updateMany.mockResolvedValue({ count: 1 });
    await service.logoutAll(user.id, {});
    expect(database.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      database.authSession.updateMany.mock.invocationCallOrder[0],
    );
  });
});
