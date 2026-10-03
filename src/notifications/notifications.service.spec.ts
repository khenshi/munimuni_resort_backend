import {
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from './notifications.service';

describe('Staff notification inbox', () => {
  const db = {
    user: { findUnique: jest.fn() },
    staffNotification: {
      findMany: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  const config = { get: jest.fn() };
  const service = new NotificationsService(
    db as unknown as PrismaService,
    config as unknown as ConfigService<Environment, true>,
  );
  beforeEach(() => {
    jest.resetAllMocks();
    config.get.mockReturnValue(true);
    db.user.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      role: { rolePermissions: [{ permission: { key: 'reservations:read' } }] },
    });
    db.staffNotification.count.mockResolvedValue(1);
    db.staffNotification.updateMany.mockResolvedValue({ count: 1 });
    db.$transaction.mockImplementation((operations: Promise<unknown>[]) =>
      Promise.all(operations),
    );
  });

  it('filters list and counts by owner, current permission grants, and linked active staff profile', async () => {
    db.staffNotification.findMany.mockResolvedValue([]);
    await service.list('user-id', { page: 1, limit: 20, unreadOnly: true });
    const input = (
      db.staffNotification.findMany.mock.calls[0] as [unknown]
    )[0] as {
      where: unknown;
    };
    const serialized = JSON.stringify(input.where);
    expect(serialized).toContain('user-id');
    expect(serialized).toContain('reservations:read');
    expect(serialized).toContain('staffScope');
    expect(serialized).toContain('ACTIVE');
    expect(serialized).toContain('"readAt":null');
    expect((db.staffNotification.count.mock.calls[0] as [unknown])[0]).toEqual({
      where: input.where,
    });
  });

  it('removes permission-scoped visibility when current grants are revoked', async () => {
    db.user.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      role: { rolePermissions: [] },
    });
    await service.unreadCount('user-id');
    expect(JSON.stringify(db.staffNotification.count.mock.calls)).toContain(
      '"in":[]',
    );
  });

  it('does not reveal notifications belonging to other users', async () => {
    db.staffNotification.updateMany.mockResolvedValue({ count: 0 });
    db.staffNotification.count.mockResolvedValue(0);
    await expect(
      service.read('owner', 'other-users-notification'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(
      JSON.stringify(db.staffNotification.updateMany.mock.calls),
    ).toContain('"userId":"owner"');
  });

  it('allows repeated mark-read without rewriting the original read timestamp', async () => {
    db.staffNotification.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.read('owner', 'notification'),
    ).resolves.toBeUndefined();
    expect(
      JSON.stringify(db.staffNotification.updateMany.mock.calls),
    ).toContain('"readAt":null');
  });

  it('uses a creation cutoff so new alerts remain unread during mark-all', async () => {
    await service.readAll('owner');
    const input = (
      db.staffNotification.updateMany.mock.calls[0] as [unknown]
    )[0] as {
      where: { AND: unknown[] };
      data: { readAt: Date };
    };
    expect(input.where.AND[1]).toEqual({
      readAt: null,
      createdAt: { lte: input.data.readAt },
    });
  });

  it('rejects suspended users and disabled notifications before accessing their inbox', async () => {
    db.user.findUnique.mockResolvedValue({ status: 'SUSPENDED' });
    await expect(service.unreadCount('user')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    config.get.mockReturnValue(false);
    await expect(service.unreadCount('user')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(db.staffNotification.count).not.toHaveBeenCalled();
  });
});
