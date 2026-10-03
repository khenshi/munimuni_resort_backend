import { Global, Module } from '@nestjs/common';
import { NotificationPublisherService } from './notification-publisher.service';
import { NotificationWorkerService } from './notification-worker.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationPublisherService,
    NotificationsService,
    NotificationWorkerService,
  ],
  exports: [NotificationPublisherService],
})
export class NotificationsModule {}
