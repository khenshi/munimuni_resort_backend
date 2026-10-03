import {
  NOTIFICATION_TYPES,
  NOTIFICATION_RESOURCE_TYPES,
} from '../notifications.constants';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ListNotificationsQueryDto extends createZodDto(
  z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      unreadOnly: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .default(false),
    })
    .strict(),
) {}

export class NotificationIdParamsDto extends createZodDto(
  z.object({ id: z.uuid() }),
) {}

export class NotificationListResponseDto extends createZodDto(
  z.object({
    data: z.array(
      z.object({
        id: z.uuid(),
        type: z.enum(NOTIFICATION_TYPES),
        title: z.string(),
        message: z.string(),
        resourceType: z.enum(NOTIFICATION_RESOURCE_TYPES),
        resourceId: z.uuid(),
        createdAt: z.iso.datetime(),
        readAt: z.iso.datetime().nullable(),
      }),
    ),
    pagination: z.object({
      page: z.number().int().positive(),
      limit: z.number().int().positive(),
      total: z.number().int().nonnegative(),
      totalPages: z.number().int().nonnegative(),
    }),
  }),
) {}

export class NotificationUnreadCountResponseDto extends createZodDto(
  z.object({ unreadCount: z.number().int().nonnegative() }),
) {}
