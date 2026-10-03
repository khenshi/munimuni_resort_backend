import {
  Controller,
  Get,
  Patch,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { CurrentUser } from '../auth/decorators/auth.decorators';
import type { AccessTokenPayload } from '../auth/auth.types';
import {
  ApiNotFoundError,
  ApiProtectedErrors,
  ApiServiceUnavailableError,
  ApiValidationError,
} from '../common/http/swagger-error.decorators';
import { ApiSuccessExample } from '../common/http/swagger-success.decorators';
import { NotificationsService } from './notifications.service';
import {
  ListNotificationsQueryDto,
  NotificationIdParamsDto,
  NotificationListResponseDto,
  NotificationUnreadCountResponseDto,
} from './dto/notifications.dto';

@ApiTags('Notifications')
@ApiBearerAuth()
@ApiProtectedErrors()
@ApiValidationError()
@ApiServiceUnavailableError('Notifications are unavailable')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({
    summary: 'List your staff notifications',
    description:
      'Only the current user’s inbox is accessible. Current permissions and linked personnel scope filter visibility. Guest email deliveries are not exposed.',
  })
  @ApiSuccessExample(NotificationListResponseDto, {
    data: [
      {
        id: 'abcbdf84-93bf-4bf5-ae55-3aa21e4650b8',
        type: 'SCHEDULE_PUBLISHED',
        title: 'Published schedule updated',
        message:
          'Your published duties or day-off schedule changed. Check your current schedule.',
        resourceType: 'DUTY_ROSTER',
        resourceId: 'd2c24e6c-694a-4087-b827-a48bdb2e9cb1',
        createdAt: '2026-10-03T08:00:00.000Z',
        readAt: null,
      },
    ],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
  })
  @ZodResponse({ status: HttpStatus.OK, type: NotificationListResponseDto })
  list(
    @CurrentUser() user: AccessTokenPayload,
    @Query() query: ListNotificationsQueryDto,
  ) {
    return this.notifications.list(user.sub, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Count your visible unread staff notifications' })
  @ApiSuccessExample(NotificationUnreadCountResponseDto, { unreadCount: 2 })
  @ZodResponse({
    status: HttpStatus.OK,
    type: NotificationUnreadCountResponseDto,
  })
  count(@CurrentUser() user: AccessTokenPayload) {
    return this.notifications.unreadCount(user.sub);
  }

  @Patch('read-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Mark your currently visible notifications as read',
    description:
      'Notifications created after the request cutoff remain unread.',
  })
  @ApiNoContentResponse()
  readAll(@CurrentUser() user: AccessTokenPayload) {
    return this.notifications.readAll(user.sub);
  }

  @Patch(':id/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Mark your notification as read',
    description:
      'Idempotent; another user’s notification or an inaccessible notification returns 404.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundError('Notification not found')
  read(
    @CurrentUser() user: AccessTokenPayload,
    @Param() params: NotificationIdParamsDto,
  ) {
    return this.notifications.read(user.sub, params.id);
  }
}
