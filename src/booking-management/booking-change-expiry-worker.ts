import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService } from '../prisma/prisma.service';
import { BookingManagementService } from './booking-management.service';

@Injectable()
export class BookingChangeExpiryWorker
  implements OnModuleInit, OnModuleDestroy
{
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly changes: BookingManagementService,
    @InjectPinoLogger(BookingChangeExpiryWorker.name)
    private readonly logger: PinoLogger,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      if (!this.running)
        this.running = this.processOne()
          .catch(() => {
            this.logger.warn({ event: 'booking_change_expiry_failed' });
          })
          .finally(() => {
            this.running = undefined;
          });
    }, 60_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  async processOne() {
    await this.prisma.$transaction((tx) =>
      this.changes.expirePaymentGatedChanges(tx),
    );
  }
}
