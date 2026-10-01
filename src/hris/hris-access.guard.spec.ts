import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { HrisAccessGuard } from './hris-access.guard';
import { HRIS_IDS as id } from './hris.examples';

describe('HRIS live access guard', () => {
  const request = {
    user: {
      sub: id.user,
      sid: id.roster,
      role: 'HR',
      permissions: ['staff:manage'],
    },
  };
  const db = { authSession: { findUnique: jest.fn() } };
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(['staff:manage']),
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => () => {},
    getClass: () => class {},
  } as unknown as ExecutionContext;
  const guard = new HrisAccessGuard(
    db as unknown as PrismaService,
    reflector as unknown as Reflector,
  );
  const session = {
    userId: id.user,
    revokedAt: null,
    expiresAt: new Date('2099-01-01'),
    user: {
      status: 'ACTIVE',
      mustChangePassword: false,
      role: {
        key: 'HR',
        rolePermissions: [{ permission: { key: 'staff:manage' } }],
      },
    },
  };
  beforeEach(() => {
    jest.clearAllMocks();
    db.authSession.findUnique.mockResolvedValue(session);
    reflector.getAllAndOverride.mockReturnValue(['staff:manage']);
  });
  it.each([
    null,
    { ...session, revokedAt: new Date() },
    { ...session, expiresAt: new Date('2000-01-01') },
    { ...session, userId: id.otherUser },
    { ...session, user: { ...session.user, status: 'SUSPENDED' } },
  ])('rejects invalid or suspended live access %#', async (value) => {
    db.authSession.findUnique.mockResolvedValue(value);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
  it('rejects live permission removal despite stale JWT grants', async () => {
    db.authSession.findUnique.mockResolvedValue({
      ...session,
      user: { ...session.user, role: { key: 'STAFF', rolePermissions: [] } },
    });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
  it('refreshes actor role and permissions from the live session', async () => {
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user.role).toBe('HR');
  });
  it('requires a password change when newly forced by administration', async () => {
    db.authSession.findUnique.mockResolvedValue({
      ...session,
      user: { ...session.user, mustChangePassword: true },
    });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
