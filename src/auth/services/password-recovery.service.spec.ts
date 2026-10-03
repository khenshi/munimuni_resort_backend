import { setTimeout as delay } from 'node:timers/promises';
import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../../audit/audit.service';
import type { Environment } from '../../config/environment.schema';
import type { PasswordRecovery } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { invalidatePasswordRecovery } from './account-security';
import {
  PasswordRecoveryService,
  RECOVERY_MESSAGE,
} from './password-recovery.service';
import { ResendEmailService } from './resend-email.service';

jest.mock('node:timers/promises', () => ({
  setTimeout: jest.fn().mockResolvedValue(undefined),
}));

type Changes = Partial<Omit<PasswordRecovery, 'failedAttempts'>> & {
  failedAttempts?: number | { increment: number };
};
const userId = 'a397bdf8-32ec-4d98-a6a8-48d93564934c';
const initialUser = {
  id: userId,
  email: 'staff@example.com',
  status: 'ACTIVE',
  passwordHash: 'old-hash',
  mustChangePassword: true,
};

describe('PasswordRecoveryService', () => {
  let user: typeof initialUser | null;
  let recovery: PasswordRecovery | null;
  let enabled: boolean;
  let sentOtp: string;
  let revoked: boolean;
  let service: PasswordRecoveryService;
  const audit = { record: jest.fn() };
  const email = { sendPasswordOtp: jest.fn() };
  const passwords = { hash: jest.fn(), verify: jest.fn() };
  const apply = (data: Changes) => {
    if (!recovery) throw new Error('Recovery does not exist');
    const failedAttempts =
      typeof data.failedAttempts === 'object'
        ? recovery.failedAttempts + data.failedAttempts.increment
        : (data.failedAttempts ?? recovery.failedAttempts);
    Object.assign(recovery, data, { failedAttempts });
    return recovery;
  };
  const db = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(({ data }: { data: Partial<typeof initialUser> }) => {
        Object.assign(user!, data);
        return Promise.resolve(user);
      }),
    },
    passwordRecovery: {
      findUnique: jest.fn(
        ({ where }: { where: { userId?: string; resetTokenHash?: string } }) =>
          Promise.resolve(
            recovery &&
              (where.userId === recovery.userId ||
                (where.resetTokenHash &&
                  where.resetTokenHash === recovery.resetTokenHash))
              ? { ...recovery }
              : null,
          ),
      ),
      upsert: jest.fn(
        ({ create, update }: { create: PasswordRecovery; update: Changes }) => {
          recovery = recovery ? apply(update) : { ...create };
          return Promise.resolve(recovery);
        },
      ),
      update: jest.fn(({ data }: { data: Changes }) =>
        Promise.resolve(apply(data)),
      ),
      updateMany: jest.fn(
        ({
          where,
          data,
        }: {
          where: {
            userId: string;
            challengeId?: string;
            otpHash?: { not: null };
          };
          data: Changes;
        }) => {
          if (
            !recovery ||
            recovery.userId !== where.userId ||
            (where.challengeId && recovery.challengeId !== where.challengeId) ||
            (where.otpHash && !recovery.otpHash)
          )
            return Promise.resolve({ count: 0 });
          apply(data);
          return Promise.resolve({ count: 1 });
        },
      ),
    },
    authSession: {
      updateMany: jest.fn(() => {
        revoked = true;
        return Promise.resolve({ count: 2 });
      }),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(),
  };

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-10-03T08:00:00.000Z') });
    jest.clearAllMocks();
    user = { ...initialUser };
    recovery = null;
    enabled = true;
    sentOtp = '';
    revoked = false;
    db.user.findUnique.mockImplementation(
      ({ where }: { where: { id?: string; email?: string } }) =>
        Promise.resolve(
          user && (where.id === user.id || where.email === user.email)
            ? { ...user }
            : null,
        ),
    );
    db.$transaction.mockImplementation(
      async (operation: (tx: typeof db) => Promise<unknown>) => {
        const before = structuredClone({ user, recovery, revoked });
        try {
          return await operation(db);
        } catch (error) {
          user = before.user;
          recovery = before.recovery;
          revoked = before.revoked;
          throw error;
        }
      },
    );
    email.sendPasswordOtp.mockImplementation((_email: string, otp: string) => {
      sentOtp = otp;
      return Promise.resolve(true);
    });
    passwords.hash.mockResolvedValue('new-hash');
    passwords.verify.mockResolvedValue(false);
    audit.record.mockResolvedValue(undefined);
    const config = {
      getOrThrow: (key: string) =>
        key === 'PASSWORD_RECOVERY_ENABLED'
          ? enabled
          : 'a-distinct-recovery-secret-at-least-32-characters',
    };
    service = new PasswordRecoveryService(
      db as unknown as PrismaService,
      config as unknown as ConfigService<Environment, true>,
      email as unknown as ResendEmailService,
      passwords,
      audit as unknown as AuditService,
    );
  });
  afterEach(() => jest.useRealTimers());

  const requestCode = () => service.request({ email: initialUser.email });
  const verifyCode = () =>
    service.verify({ email: initialUser.email, otp: sentOtp });
  const reset = (resetToken: string) =>
    service.reset(
      { resetToken, newPassword: 'a-new-secure-password' },
      { ipAddress: '127.0.0.1' },
    );

  it('stores only hashed codes and activates them after delivery', async () => {
    expect(await requestCode()).toEqual({ message: RECOVERY_MESSAGE });
    expect(sentOtp).toMatch(/^\d{6}$/);
    expect(recovery?.otpHash).toMatch(/^[a-f0-9]{64}$/);
    expect(recovery?.otpHash).not.toBe(sentOtp);
    expect(recovery?.deliveredAt).toEqual(new Date());
    expect(delay).toHaveBeenCalledWith(3000);
    expect(db.$queryRaw).toHaveBeenCalled();
  });

  it.each(['unknown', 'suspended'])(
    'returns a generic padded response for %s accounts',
    async (kind) => {
      if (kind === 'unknown') user = null;
      else user!.status = 'SUSPENDED';
      expect(await requestCode()).toEqual({ message: RECOVERY_MESSAGE });
      expect(email.sendPasswordOtp).not.toHaveBeenCalled();
      expect(delay).toHaveBeenCalledWith(3000);
    },
  );

  it('enforces cooldown and replaces old credentials after 60 seconds', async () => {
    await requestCode();
    const previousId = recovery!.challengeId;
    await requestCode();
    expect(email.sendPasswordOtp).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(60_000);
    await requestCode();
    expect(email.sendPasswordOtp).toHaveBeenCalledTimes(2);
    expect(recovery!.challengeId).not.toBe(previousId);
    expect(recovery!.sendCount).toBe(2);
  });

  it('caps sends per hour and opens a new window at its boundary', async () => {
    for (let i = 0; i < 6; i++) {
      await requestCode();
      jest.advanceTimersByTime(60_000);
    }
    expect(email.sendPasswordOtp).toHaveBeenCalledTimes(5);
    jest.advanceTimersByTime(54 * 60_000);
    await requestCode();
    expect(email.sendPasswordOtp).toHaveBeenCalledTimes(6);
    expect(recovery!.sendCount).toBe(1);
  });

  it('commits incorrect attempts, preserves them on resend, and exhausts the hour', async () => {
    await requestCode();
    const wrong = () => (sentOtp === '000000' ? '111111' : '000000');
    for (let i = 0; i < 3; i++)
      await expect(
        service.verify({ email: initialUser.email, otp: wrong() }),
      ).rejects.toBeInstanceOf(BadRequestException);
    jest.advanceTimersByTime(60_000);
    await requestCode();
    expect(recovery!.failedAttempts).toBe(3);
    for (let i = 0; i < 2; i++)
      await expect(
        service.verify({ email: initialUser.email, otp: wrong() }),
      ).rejects.toBeInstanceOf(BadRequestException);
    await expect(verifyCode()).rejects.toBeInstanceOf(BadRequestException);
    jest.advanceTimersByTime(60_000);
    await requestCode();
    expect(email.sendPasswordOtp).toHaveBeenCalledTimes(2);
  });

  it('rejects expired codes at exactly ten minutes', async () => {
    await requestCode();
    jest.advanceTimersByTime(600_000);
    await expect(verifyCode()).rejects.toBeInstanceOf(BadRequestException);
  });

  it('consumes OTPs and returns a token whose plaintext is not stored', async () => {
    await requestCode();
    const result = await verifyCode();
    expect(result.resetToken).toMatch(/^[a-f0-9]{64}$/);
    expect(recovery!.resetTokenHash).not.toBe(result.resetToken);
    expect(recovery!.otpHash).toBeNull();
    expect(result.expiresAt).toBe(new Date(Date.now() + 300_000).toISOString());
    await expect(verifyCode()).rejects.toBeInstanceOf(BadRequestException);
  });

  it('invalidates reset tokens on resend', async () => {
    await requestCode();
    const { resetToken } = await verifyCode();
    jest.advanceTimersByTime(60_000);
    await requestCode();
    await expect(reset(resetToken)).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(['failed', 'pending'])('rejects %s delivery codes', async (kind) => {
    email.sendPasswordOtp.mockImplementation(
      async (_email: string, otp: string) => {
        sentOtp = otp;
        if (kind === 'pending')
          await expect(verifyCode()).rejects.toBeInstanceOf(
            BadRequestException,
          );
        return false;
      },
    );
    expect(await requestCode()).toEqual({ message: RECOVERY_MESSAGE });
    expect(recovery!.otpHash).toBeNull();
    await expect(verifyCode()).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not reactivate a challenge invalidated while email is being sent', async () => {
    email.sendPasswordOtp.mockImplementation(async () => {
      await invalidatePasswordRecovery(
        db as unknown as Parameters<typeof invalidatePasswordRecovery>[0],
        userId,
      );
      return true;
    });
    await requestCode();
    expect(recovery!.deliveredAt).toBeNull();
    expect(recovery!.otpHash).toBeNull();
  });

  it('atomically updates the password, clears the token, revokes sessions, and audits without secrets', async () => {
    await requestCode();
    const { resetToken } = await verifyCode();
    await reset(resetToken);
    expect(user!.passwordHash).toBe('new-hash');
    expect(user!.mustChangePassword).toBe(false);
    expect(revoked).toBe(true);
    expect(recovery!.resetTokenHash).toBeNull();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AUTH_PASSWORD_RECOVERED',
        actorUserId: userId,
      }),
      db,
    );
    const auditData = JSON.stringify(audit.record.mock.calls);
    for (const secret of [
      sentOtp,
      resetToken,
      'a-new-secure-password',
      initialUser.email,
    ])
      expect(auditData).not.toContain(secret);
    await expect(reset(resetToken)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects reset tokens at exactly five minutes', async () => {
    await requestCode();
    const { resetToken } = await verifyCode();
    jest.advanceTimersByTime(300_000);
    await expect(reset(resetToken)).rejects.toBeInstanceOf(BadRequestException);
    expect(revoked).toBe(false);
  });

  it('rejects suspended accounts at verification and reset', async () => {
    await requestCode();
    user!.status = 'SUSPENDED';
    await expect(verifyCode()).rejects.toBeInstanceOf(BadRequestException);
    user!.status = 'ACTIVE';
    const { resetToken } = await verifyCode();
    user!.status = 'SUSPENDED';
    await expect(reset(resetToken)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects the current password without consuming the reset token', async () => {
    await requestCode();
    const { resetToken } = await verifyCode();
    passwords.verify.mockResolvedValue(true);
    await expect(reset(resetToken)).rejects.toThrow(
      'New password must be different',
    );
    expect(recovery!.resetTokenHash).not.toBeNull();
    expect(revoked).toBe(false);
  });

  it('rolls back password and token changes if the audit write fails', async () => {
    await requestCode();
    const { resetToken } = await verifyCode();
    audit.record.mockRejectedValue(new Error('Audit unavailable'));
    await expect(reset(resetToken)).rejects.toThrow('Audit unavailable');
    expect(user!.passwordHash).toBe('old-hash');
    expect(recovery!.resetTokenHash).not.toBeNull();
    expect(revoked).toBe(false);
  });

  it('rejects all operations consistently while disabled', async () => {
    enabled = false;
    await expect(requestCode()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(verifyCode()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(reset('a'.repeat(64))).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('rejects a token invalidated between its initial lookup and the locked transaction', async () => {
    await requestCode();
    const { resetToken } = await verifyCode();
    passwords.hash.mockImplementation(async () => {
      await invalidatePasswordRecovery(
        db as unknown as Parameters<typeof invalidatePasswordRecovery>[0],
        userId,
      );
      return 'new-hash';
    });
    await expect(reset(resetToken)).rejects.toBeInstanceOf(BadRequestException);
    expect(user!.passwordHash).toBe('old-hash');
    expect(revoked).toBe(false);
  });

  it('rejects a token that expires during current-password comparison', async () => {
    await requestCode();
    const { resetToken } = await verifyCode();
    passwords.verify.mockImplementation(() => {
      jest.advanceTimersByTime(300_000);
      return Promise.resolve(false);
    });
    await expect(reset(resetToken)).rejects.toBeInstanceOf(BadRequestException);
    expect(user!.passwordHash).toBe('old-hash');
    expect(revoked).toBe(false);
  });
});
