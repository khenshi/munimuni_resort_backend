import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import {
  ListNotificationsQueryDto,
  NotificationListResponseDto,
} from './dto/notifications.dto';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async list(userId: string, query: ListNotificationsQueryDto) {
    const visibility = await this.visibility(userId);
    const where: Prisma.StaffNotificationWhereInput = {
      AND: [visibility, query.unreadOnly ? { readAt: null } : {}],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.staffNotification.findMany({
        where,
        include: { event: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit,
        skip: (query.page - 1) * query.limit,
      }),
      this.prisma.staffNotification.count({ where }),
    ]);
    return NotificationListResponseDto.schema.parse({
      data: items.map((item) => ({
        id: item.id,
        type: item.event.type,
        title: item.event.title,
        message: item.event.message,
        resourceType: item.event.resourceType,
        resourceId: item.event.resourceId,
        createdAt: item.createdAt.toISOString(),
        readAt: item.readAt?.toISOString() ?? null,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    });
  }

  async unreadCount(userId: string) {
    return {
      unreadCount: await this.prisma.staffNotification.count({
        where: { AND: [await this.visibility(userId), { readAt: null }] },
      }),
    };
  }

  async read(userId: string, id: string) {
    const visibility = await this.visibility(userId);
    const where = { AND: [visibility, { id }] };
    const result = await this.prisma.staffNotification.updateMany({
      where: { AND: [where, { readAt: null }] },
      data: { readAt: new Date() },
    });
    if (
      !result.count &&
      !(await this.prisma.staffNotification.count({ where }))
    )
      throw new NotFoundException('Notification not found');
  }

  async readAll(userId: string) {
    const cutoff = new Date();
    await this.prisma.staffNotification.updateMany({
      where: {
        AND: [
          await this.visibility(userId),
          { readAt: null, createdAt: { lte: cutoff } },
        ],
      },
      data: { readAt: cutoff },
    });
  }

  private async visibility(
    userId: string,
  ): Promise<Prisma.StaffNotificationWhereInput> {
    if (!this.config.get('NOTIFICATIONS_ENABLED', { infer: true }))
      throw new ServiceUnavailableException('Notifications are unavailable');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        status: true,
        role: {
          select: {
            rolePermissions: {
              select: { permission: { select: { key: true } } },
            },
          },
        },
      },
    });
    if (!user || user.status !== 'ACTIVE')
      throw new UnauthorizedException('Account is inactive');
    const permissions = user.role.rolePermissions.map(
      (grant) => grant.permission.key,
    );
    return {
      userId,
      AND: [
        {
          OR: [
            { requiredPermission: null },
            { requiredPermission: { in: permissions } },
          ],
        },
        {
          OR: [
            { staffScopeId: null },
            { staffScope: { userId, status: 'ACTIVE' } },
          ],
        },
      ],
    };
  }
}
