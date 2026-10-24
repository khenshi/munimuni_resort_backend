import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Environment } from '../config/environment.schema';
import { PrismaService } from '../prisma/prisma.service';
import { guestDeliveryContent } from './email/guest-email';

@Injectable()
export class NotificationWorkerService
  implements OnModuleInit, OnModuleDestroy
{
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Environment, true>,
    private readonly logger: PinoLogger,
  ) {}

  onModuleInit() {
    if (!this.config.get('NOTIFICATION_WORKER_ENABLED', { infer: true }))
      return;
    this.timer = setInterval(() => {
      if (!this.running)
        this.running = this.processOne()
          .catch(() => {
            this.logger.warn({ event: 'notification_worker_failed' });
          })
          .finally(() => {
            this.running = undefined;
          });
    }, 1000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  async processOne(): Promise<void> {
    if (
      !this.config.get('NOTIFICATIONS_ENABLED', { infer: true }) ||
      !this.config.get('NOTIFICATION_EMAIL_ENABLED', { infer: true }) ||
      !this.config.get('NOTIFICATION_WORKER_ENABLED', { infer: true }) ||
      this.config.getOrThrow('EMAIL_PROVIDER', { infer: true }) === 'disabled'
    )
      return;
    const delivery = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM notification_email_deliveries WHERE (status = 'PENDING' AND (next_attempt_at <= now() OR created_at <= now() - interval '23 hours')) OR (status = 'SENDING' AND lease_until < now()) ORDER BY next_attempt_at, id FOR UPDATE SKIP LOCKED LIMIT 1`;
      if (!rows[0]) return null;
      const record = await tx.notificationEmailDelivery.findUniqueOrThrow({
        where: { id: rows[0].id },
      });
      if (
        record.attempts >= 6 ||
        Date.now() - record.createdAt.getTime() >= 23 * 60 * 60 * 1000
      ) {
        await tx.notificationEmailDelivery.update({
          where: { id: record.id },
          data: { status: 'FAILED', leaseId: null, leaseUntil: null },
        });
        return null;
      }
      return tx.notificationEmailDelivery.update({
        where: { id: record.id },
        include: { event: { select: { type: true, title: true } } },
        data: {
          status: 'SENDING',
          attempts: { increment: 1 },
          leaseId: randomUUID(),
          leaseUntil: new Date(Date.now() + 30_000),
        },
      });
    });
    if (!delivery) return;
    if (delivery.reviewerUserId) {
      const reviewer = await this.prisma.user.findFirst({
        where: {
          id: delivery.reviewerUserId,
          status: 'ACTIVE',
          email: delivery.recipient,
          role: {
            rolePermissions: {
              some: { permission: { key: 'reservations:review_requests' } },
            },
          },
        },
        select: { id: true },
      });
      if (!reviewer) {
        await this.prisma.notificationEmailDelivery.updateMany({
          where: {
            id: delivery.id,
            leaseId: delivery.leaseId,
            status: 'SENDING',
          },
          data: { status: 'FAILED', leaseId: null, leaseUntil: null },
        });
        return;
      }
    }
    let accepted = false;
    let permanent = false;
    let retryAfterMs = 0;
    try {
      const content = delivery.reviewerUserId
        ? { text: delivery.body }
        : guestDeliveryContent(delivery);
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.getOrThrow('RESEND_API_KEY', { infer: true })}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `notification/${delivery.id}`,
        },
        body: JSON.stringify({
          from: delivery.sender,
          to: [delivery.recipient],
          subject: delivery.subject,
          text: content.text,
          ...('html' in content ? { html: content.html } : {}),
        }),
        signal: AbortSignal.timeout(5000),
      });
      await response.body?.cancel();
      accepted = response.ok;
      if (response.status === 429) {
        const delay = Number(response.headers?.get('retry-after'));
        if (Number.isFinite(delay) && delay > 0)
          retryAfterMs = Math.min(delay * 1000, 23 * 60 * 60 * 1000);
      }
      permanent =
        response.status >= 400 &&
        response.status < 500 &&
        ![408, 409, 429].includes(response.status);
    } catch {
      accepted = false;
    }
    const failed = !accepted && (permanent || delivery.attempts >= 6);
    await this.prisma.notificationEmailDelivery.updateMany({
      where: { id: delivery.id, leaseId: delivery.leaseId, status: 'SENDING' },
      data: {
        status: accepted ? 'ACCEPTED' : failed ? 'FAILED' : 'PENDING',
        acceptedAt: accepted ? new Date() : null,
        nextAttemptAt: new Date(
          Date.now() +
            Math.max(
              retryAfterMs,
              Math.min(3_600_000, 30_000 * 2 ** (delivery.attempts - 1)),
            ),
        ),
        leaseId: null,
        leaseUntil: null,
      },
    });
    if (!accepted)
      this.logger.warn({
        event: 'notification_email_failed',
        retryable: !failed,
      });
  }
}
