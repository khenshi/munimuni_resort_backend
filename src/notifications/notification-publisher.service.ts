import type { NotificationType } from './notifications.constants';
import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment.schema';
import { Prisma } from '../generated/prisma/client';
import {
  createGuestEmailBody,
  createConfirmationEmailBody,
} from './email/guest-email';
import {
  confirmationVisitDetails,
  confirmationVisitReservationSelect,
} from './email/confirmation-details';
import type { EmailView } from './email/email-layout';

export interface NotificationTrigger {
  action: string;
  targetType: string;
  targetId?: string;
  actorUserId?: string;
  details?: Prisma.InputJsonObject;
}

const rules: Record<
  string,
  { type: NotificationType; title: string; permission: string; guest: boolean }
> = {
  'equipment_rental.issued': {
    type: 'RENTAL_PAYMENT_RECEIVED',
    title: 'Rental payment received',
    permission: 'rentals:read',
    guest: true,
  },
  'equipment_rental.payment_recorded': {
    type: 'RENTAL_PAYMENT_RECORDED',
    title: 'Rental payment recorded',
    permission: 'rentals:read',
    guest: true,
  },
  'equipment_rental.payment_voided': {
    type: 'RENTAL_PAYMENT_VOIDED',
    title: 'Rental payment voided',
    permission: 'rentals:read',
    guest: true,
  },
  'equipment_rental.extended': {
    type: 'RENTAL_EXTENDED',
    title: 'Rental extension payment received',
    permission: 'rentals:read',
    guest: true,
  },
  'equipment_rental.charge_added': {
    type: 'RENTAL_CHARGE_ADDED',
    title: 'Rental charge added',
    permission: 'rentals:read',
    guest: true,
  },
  RESERVATION_CREATED: {
    type: 'BOOKING_CONFIRMED',
    title: 'Booking confirmed',
    permission: 'reservations:read',
    guest: true,
  },
  'reservation.auto_confirmed': {
    type: 'BOOKING_CONFIRMED',
    title: 'Booking confirmed',
    permission: 'reservations:read',
    guest: true,
  },
  RESERVATION_STATUS_UPDATED: {
    type: 'BOOKING_STATUS_CHANGED',
    title: 'Booking status changed',
    permission: 'reservations:read',
    guest: true,
  },
  RESERVATION_UNITS_ASSIGNED: {
    type: 'BOOKING_ACCOMMODATION_CHANGED',
    title: 'Booking accommodation changed',
    permission: 'reservations:read',
    guest: true,
  },
  'reservation.occupants_replaced': {
    type: 'BOOKING_OCCUPANTS_CHANGED',
    title: 'Booking occupants updated',
    permission: 'reservations:read',
    guest: true,
  },
  'reservation.checked_in': {
    type: 'CHECK_IN_RECORDED',
    title: 'Check-in recorded',
    permission: 'reservations:read',
    guest: true,
  },
  'reservation.checked_out': {
    type: 'CHECK_OUT_RECORDED',
    title: 'Checkout recorded',
    permission: 'reservations:read',
    guest: true,
  },
  'reservation.auto_confirmation_blocked': {
    type: 'BOOKING_ASSIGNMENT_REQUIRED',
    title: 'Booking needs accommodation assignment',
    permission: 'reservations:assign',
    guest: false,
  },
  'reservation.additional_charge_added': {
    type: 'BOOKING_CHARGE_ADDED',
    title: 'Booking charge added',
    permission: 'payments:read',
    guest: true,
  },
  'payment.recorded': {
    type: 'PAYMENT_RECORDED',
    title: 'Payment recorded',
    permission: 'payments:read',
    guest: true,
  },
  'payment.voided': {
    type: 'PAYMENT_VOIDED',
    title: 'Payment voided',
    permission: 'payments:read',
    guest: true,
  },
  'payment.refund_recorded': {
    type: 'REFUND_RECORDED',
    title: 'Refund recorded',
    permission: 'payments:read',
    guest: true,
  },
  'payment.refund_voided': {
    type: 'REFUND_VOIDED',
    title: 'Refund voided',
    permission: 'payments:read',
    guest: true,
  },
  'payment_submission.created': {
    type: 'PAYMENT_PROOF_SUBMITTED',
    title: 'Payment proof awaiting review',
    permission: 'payments:review',
    guest: true,
  },
  'payment_submission.approved': {
    type: 'PAYMENT_PROOF_APPROVED',
    title: 'Payment proof approved',
    permission: 'payments:review',
    guest: true,
  },
  'payment_submission.rejected': {
    type: 'PAYMENT_PROOF_REJECTED',
    title: 'Payment proof rejected',
    permission: 'payments:review',
    guest: true,
  },
  'booking_payment_request.submitted': {
    type: 'BOOKING_REQUEST_SUBMITTED',
    title: 'Booking request received',
    permission: 'payments:review',
    guest: true,
  },
  'booking_payment_request.approved': {
    type: 'BOOKING_REQUEST_APPROVED',
    title: 'Booking request approved',
    permission: 'payments:review',
    guest: false,
  },
  'booking_payment_request.rejected': {
    type: 'BOOKING_REQUEST_REJECTED',
    title: 'Booking request rejected',
    permission: 'payments:review',
    guest: true,
  },
  'booking_payment_request.units_reassigned': {
    type: 'BOOKING_REQUEST_ACCOMMODATION_CHANGED',
    title: 'Booking request accommodation changed',
    permission: 'payments:review',
    guest: false,
  },
};

@Injectable()
export class NotificationPublisherService {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  async publish(
    tx: Prisma.TransactionClient,
    input: NotificationTrigger,
  ): Promise<void> {
    if (
      !this.config.get('NOTIFICATIONS_ENABLED', { infer: true }) ||
      !input.targetId
    )
      return;
    if (
      input.action === 'HOUSEKEEPING_TASK_ASSIGNED' ||
      input.action === 'HOUSEKEEPING_TASK_CLAIMED'
    ) {
      await this.task(tx, input);
      return;
    }
    const beforeUnitIds = input.details?.beforeUnitIds;
    const afterUnitIds = input.details?.afterUnitIds;
    if (
      input.action === 'RESERVATION_UNITS_ASSIGNED' &&
      Array.isArray(beforeUnitIds) &&
      Array.isArray(afterUnitIds)
    ) {
      const before = beforeUnitIds.filter(
        (value: unknown): value is string => typeof value === 'string',
      );
      const after = afterUnitIds.filter(
        (value: unknown): value is string => typeof value === 'string',
      );
      if (JSON.stringify(before.sort()) === JSON.stringify(after.sort()))
        return;
    }
    const rule = rules[input.action];
    if (!rule) return;
    let reservationId: string | null =
      input.targetType === 'RESERVATION' ? input.targetId : null;
    let suffix = '';
    let reviewStatus: string | undefined;
    let rentalStatus: string | undefined;
    if (input.targetType === 'EQUIPMENT_RENTAL') {
      const rental = await tx.equipmentRental.findUniqueOrThrow({
        where: { id: input.targetId },
      });
      reservationId = rental.reservationId;
      rentalStatus = rental.status;
      suffix = ` Rental reference: ${rental.reference}.`;
    } else if (input.targetType === 'PAYMENT') {
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: input.targetId },
      });
      reservationId = payment.reservationId;
      suffix = ` Payment ${payment.reference}: PHP ${payment.amount.toFixed(2)}.`;
    } else if (input.targetType === 'PAYMENT_REFUND') {
      const refund = await tx.paymentRefund.findUniqueOrThrow({
        where: { id: input.targetId },
        include: { payment: true },
      });
      reservationId = refund.payment.reservationId;
      suffix = ` Refund ${refund.reference}: PHP ${refund.amount.toFixed(2)}.`;
    } else if (input.targetType === 'PAYMENT_SUBMISSION') {
      const submission = await tx.paymentSubmission.findUniqueOrThrow({
        where: { id: input.targetId },
      });
      reservationId = submission.reservationId;
      reviewStatus = submission.status;
    } else if (input.targetType === 'RESERVATION_ADDITIONAL_CHARGE') {
      const charge = await tx.reservationAdditionalCharge.findUniqueOrThrow({
        where: { id: input.targetId },
      });
      reservationId = charge.reservationId;
      suffix = ` Additional charge: PHP ${charge.subtotal.toFixed(2)}.`;
    }
    let email: string | null = null;
    let reference: string;
    let revision: string;
    let status: string;
    let resourceType = input.targetType;
    let resourceId = input.targetId;
    if (input.targetType === 'BOOKING_PAYMENT_REQUEST') {
      const request = await tx.bookingPaymentRequest.findUniqueOrThrow({
        where: { id: input.targetId },
        include: { checkoutHold: { select: { contactEmail: true } } },
      });
      email = request.checkoutHold.contactEmail;
      reference = request.reference;
      status = request.status;
      revision = request.status;
    } else {
      if (!reservationId) return;
      const reservation = await tx.reservation.findUniqueOrThrow({
        where: { id: reservationId },
      });
      email = reservation.contactEmail;
      reference = reservation.bookingReference;
      status = reviewStatus ?? rentalStatus ?? reservation.status;
      revision = reservation.updatedAt.toISOString();
      if (
        !['PAYMENT_SUBMISSION', 'EQUIPMENT_RENTAL'].includes(input.targetType)
      ) {
        resourceType = 'RESERVATION';
        resourceId = reservation.id;
      }
    }
    const confirmed =
      input.action === 'RESERVATION_CREATED' ||
      input.action === 'reservation.auto_confirmed';
    const type: NotificationType =
      input.action === 'RESERVATION_STATUS_UPDATED' && status === 'CANCELLED'
        ? 'BOOKING_CANCELLED'
        : rule.type;
    const repeatable = [
      'RESERVATION_STATUS_UPDATED',
      'RESERVATION_UNITS_ASSIGNED',
      'reservation.occupants_replaced',
      'reservation.auto_confirmation_blocked',
      'booking_payment_request.units_reassigned',
      'equipment_rental.payment_recorded',
      'equipment_rental.payment_voided',
      'equipment_rental.extended',
      'equipment_rental.charge_added',
    ].includes(input.action);
    const key = confirmed
      ? `confirmed:${resourceId}`
      : `${type}:${input.targetId}${repeatable ? ':' + (input.action === 'reservation.auto_confirmation_blocked' ? revision : randomUUID()) : ''}`;
    const title =
      input.action === 'RESERVATION_STATUS_UPDATED' && status === 'CANCELLED'
        ? 'Booking cancelled'
        : rule.title;
    const statusLabel =
      input.targetType === 'PAYMENT_SUBMISSION'
        ? 'Review status'
        : input.targetType === 'EQUIPMENT_RENTAL'
          ? 'Rental status'
          : input.targetType === 'BOOKING_PAYMENT_REQUEST'
            ? 'Request status'
            : 'Booking status';
    let message = `${reference}: ${title.toLowerCase()}. ${statusLabel}: ${status.toLowerCase().replaceAll('_', ' ')}.${suffix}`;
    if (input.action === 'booking_payment_request.submitted')
      message +=
        ' Payment proof is awaiting review; your booking is not confirmed.';
    const users = await tx.user.findMany({
      where: {
        status: 'ACTIVE',
        role: {
          rolePermissions: { some: { permission: { key: rule.permission } } },
        },
      },
      select: { id: true },
    });
    let bookingDetails: EmailView['details'];
    if (
      confirmed &&
      email &&
      this.config.get('NOTIFICATION_EMAIL_ENABLED', { infer: true })
    ) {
      const reservation = await tx.reservation.findUniqueOrThrow({
        where: { id: reservationId! },
        select: confirmationVisitReservationSelect,
      });
      bookingDetails = confirmationVisitDetails(reservation);
    }
    await this.persist(
      tx,
      { key, type, resourceType, resourceId, title, message },
      users.map((user) => ({
        userId: user.id,
        requiredPermission: rule.permission,
      })),
      rule.guest ? email : null,
      bookingDetails,
    );
  }

  async bookingChange(
    tx: Prisma.TransactionClient,
    input: {
      reservationId: string;
      reference: string;
      changeId: string;
      type: string;
      message: string;
      emails: string[];
      reviewers: boolean;
    },
  ) {
    if (!this.config.get('NOTIFICATIONS_ENABLED', { infer: true })) return;
    const operational = [
      'BOOKING_AMENDED',
      'BOOKING_CANCELLED',
      'BOOKING_REVISION_HOLD',
      'BOOKING_REVISION_RESOLVED',
    ].includes(input.type);
    const permission = operational
      ? 'reservations:read'
      : 'reservations:review_requests';
    const users = await tx.user.findMany({
      where: {
        status: 'ACTIVE',
        role: {
          rolePermissions: {
            some: { permission: { key: permission } },
          },
        },
      },
      select: { id: true, email: true },
    });
    const title = input.type.toLowerCase().replaceAll('_', ' ');
    const key = `booking-change:${input.changeId}:${input.type}`;
    await this.persist(
      tx,
      {
        key,
        type: input.type,
        resourceType: operational ? 'RESERVATION' : 'BOOKING_CHANGE',
        resourceId: operational ? input.reservationId : input.changeId,
        title,
        message: `${input.reference}: ${input.message}`,
      },
      users.map((u) => ({
        userId: u.id,
        requiredPermission: permission,
      })),
      input.emails[0] ?? null,
    );
    if (
      !this.config.get('NOTIFICATION_EMAIL_ENABLED', { infer: true }) ||
      this.config.getOrThrow('EMAIL_PROVIDER', { infer: true }) === 'disabled'
    )
      return;
    const event = await tx.notificationEvent.findUniqueOrThrow({
      where: { deduplicationKey: key },
    });
    const recipients = [
      ...input.emails.slice(1).map((email) => ({
        email,
        key: createHash('sha256').update(email).digest('hex'),
        reviewerUserId: null as string | null,
      })),
      ...(input.reviewers
        ? users.map((u) => ({
            email: u.email,
            key: `staff:${u.id}`,
            reviewerUserId: u.id,
          }))
        : []),
    ];
    for (const r of recipients)
      await tx.notificationEmailDelivery.upsert({
        where: {
          eventId_recipientKey: { eventId: event.id, recipientKey: r.key },
        },
        update: {},
        create: {
          eventId: event.id,
          recipientKey: r.key,
          reviewerUserId: r.reviewerUserId,
          recipient: r.email,
          sender: this.config.getOrThrow('RESEND_FROM_EMAIL', { infer: true }),
          subject: `MuniMuni: ${title}`,
          body: r.reviewerUserId
            ? `${input.reference}: ${input.message}`
            : createGuestEmailBody(
                `${input.reference}: ${input.message}`,
                event.createdAt,
              ),
        },
      });
  }

  async schedule(
    tx: Prisma.TransactionClient,
    rosterId: string,
    version: number,
    staffIds: string[],
    released = false,
  ): Promise<void> {
    if (!this.config.get('NOTIFICATIONS_ENABLED', { infer: true })) return;
    const staff = await tx.staffProfile.findMany({
      where: {
        id: { in: [...new Set(staffIds)] },
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
      },
      select: { id: true, userId: true },
    });
    for (const person of staff) {
      if (!person.userId) continue;
      const title = released
        ? 'Published duty released'
        : 'Published schedule updated';
      await this.persist(
        tx,
        {
          key: `schedule:${rosterId}:${version}:${person.id}:${released}`,
          type: released ? 'DUTY_RELEASED' : 'SCHEDULE_PUBLISHED',
          resourceType: released ? 'STAFF_LEAVE' : 'DUTY_ROSTER',
          resourceId: rosterId,
          title,
          message: released
            ? 'A published duty was released following approved leave. Check your current duties.'
            : 'Your published duties or day-off schedule changed. Check your current schedule.',
        },
        [{ userId: person.userId, staffScopeId: person.id }],
        null,
      );
    }
  }

  private async task(tx: Prisma.TransactionClient, input: NotificationTrigger) {
    const task = await tx.housekeepingTask.findUniqueOrThrow({
      where: { id: input.targetId! },
      include: { accommodationUnit: { select: { code: true } } },
    });
    const before =
      typeof input.details?.before === 'string' ? input.details.before : null;
    const ids = [task.assignedToStaffId, before].filter(
      (id): id is string => !!id,
    );
    const staff = await tx.staffProfile.findMany({
      where: { id: { in: ids }, status: 'ACTIVE', user: { status: 'ACTIVE' } },
      select: { id: true, userId: true },
    });
    for (const person of staff) {
      if (!person.userId) continue;
      const assigned = person.id === task.assignedToStaffId;
      const title = assigned
        ? 'Housekeeping task assigned'
        : task.assignedToStaffId
          ? 'Housekeeping task reassigned'
          : 'Housekeeping assignment removed';
      await this.persist(
        tx,
        {
          key: `task:${task.id}:${task.updatedAt.toISOString()}:${person.id}`,
          type: assigned ? 'TASK_ASSIGNED' : 'TASK_UNASSIGNED',
          resourceType: 'HOUSEKEEPING_TASK',
          resourceId: task.id,
          title,
          message: assigned
            ? `You were assigned housekeeping work for ${task.accommodationUnit.code}.`
            : `Housekeeping work for ${task.accommodationUnit.code} is no longer assigned to you.`,
        },
        [
          {
            userId: person.userId,
            requiredPermission: 'housekeeping:read',
            staffScopeId: person.id,
          },
        ],
        null,
      );
    }
  }

  private async persist(
    tx: Prisma.TransactionClient,
    event: {
      key: string;
      type: string;
      resourceType: string;
      resourceId: string;
      title: string;
      message: string;
    },
    recipients: {
      userId: string;
      requiredPermission?: string;
      staffScopeId?: string;
    }[],
    email: string | null,
    bookingDetails?: EmailView['details'],
  ) {
    const record = await tx.notificationEvent.upsert({
      where: { deduplicationKey: event.key },
      update: {},
      create: {
        deduplicationKey: event.key,
        type: event.type,
        resourceType: event.resourceType,
        resourceId: event.resourceId,
        title: event.title,
        message: event.message,
      },
    });
    if (recipients.length)
      await tx.staffNotification.createMany({
        data: recipients.map((recipient) => ({
          ...recipient,
          eventId: record.id,
        })),
        skipDuplicates: true,
      });
    if (
      email &&
      this.config.get('NOTIFICATION_EMAIL_ENABLED', { infer: true }) &&
      this.config.getOrThrow('EMAIL_PROVIDER', { infer: true }) !== 'disabled'
    )
      await tx.notificationEmailDelivery.upsert({
        where: {
          eventId_recipientKey: { eventId: record.id, recipientKey: 'guest' },
        },
        update: {},
        create: {
          eventId: record.id,
          recipient: email,
          sender: this.config.getOrThrow('RESEND_FROM_EMAIL', { infer: true }),
          subject: `MuniMuni: ${record.title}`,
          body: bookingDetails
            ? createConfirmationEmailBody(
                record.message,
                record.createdAt,
                bookingDetails,
                true,
              )
            : createGuestEmailBody(record.message, record.createdAt),
        },
      });
  }
}
