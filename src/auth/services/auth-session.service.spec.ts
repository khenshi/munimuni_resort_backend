import { UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AccessTokenPayload } from '../auth.types';
import { AuthSessionService } from './auth-session.service';

const payload: AccessTokenPayload = {
  sub: 'user-id',
  sid: 'session-id',
  type: 'access',
  role: 'ADMIN',
  permissions: [],
  mustChangePassword: false,
};

describe('AuthSessionService', () => {
  const prisma = { authSession: { findUnique: jest.fn() } };
  const service = new AuthSessionService(prisma as unknown as PrismaService);
  const active = () => ({
    userId: payload.sub,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    user: { status: 'ACTIVE' },
  });

  it('accepts a live matching session', async () => {
    prisma.authSession.findUnique.mockResolvedValue(active());
    await expect(service.validate(payload)).resolves.toBeUndefined();
    expect(prisma.authSession.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: payload.sid } }),
    );
  });

  it.each(['missing', 'revoked', 'expired', 'mismatched', 'suspended'])(
    'rejects a %s session',
    async (kind) => {
      const session = active();
      const invalid =
        kind === 'missing'
          ? null
          : {
              ...session,
              ...(kind === 'revoked' ? { revokedAt: new Date() } : {}),
              ...(kind === 'expired' ? { expiresAt: new Date() } : {}),
              ...(kind === 'mismatched' ? { userId: 'other-user' } : {}),
              ...(kind === 'suspended'
                ? { user: { status: 'SUSPENDED' } }
                : {}),
            };
      prisma.authSession.findUnique.mockResolvedValue(invalid);
      await expect(service.validate(payload)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    },
  );
});
