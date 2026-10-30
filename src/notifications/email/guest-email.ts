import type { NotificationType } from '../notifications.constants';
import {
  EMAIL_BRAND,
  formatNotificationTime,
  formatPeso,
  renderEmail,
} from './email-layout';
import type { EmailTone, EmailView } from './email-layout';

type GuestEmailType = Exclude<
  NotificationType,
  | 'BOOKING_ASSIGNMENT_REQUIRED'
  | 'BOOKING_REQUEST_APPROVED'
  | 'BOOKING_REQUEST_ACCOMMODATION_CHANGED'
  | 'TASK_ASSIGNED'
  | 'TASK_UNASSIGNED'
  | 'SCHEDULE_PUBLISHED'
  | 'DUTY_RELEASED'
>;

interface EventCopy {
  title: string;
  preview: string;
  status: string;
  tone: EmailTone;
  notice: string;
  cta: string;
}

function copy(
  title: string,
  preview: string,
  status: string,
  tone: EmailTone,
  notice: string,
  cta = 'View booking details',
): EventCopy {
  return { title, preview, status, tone, notice, cta };
}

// Presentation only: these keys do not add triggers or change recipient rules.
export const GUEST_EMAIL_COPY = {
  BOOKING_CONFIRMED: copy(
    'Your booking is confirmed',
    'We look forward to welcoming you to Muni-Muni Resort.',
    'Booking confirmed',
    'success',
    'Review your booking details before your visit. Any remaining balance is shown on the booking website.',
  ),
  BOOKING_STATUS_CHANGED: copy(
    'An update to your booking',
    'There is an update to your resort booking.',
    'Booking status updated',
    'info',
    'Use your booking reference to see the latest details.',
  ),
  BOOKING_CANCELLED: copy(
    'Your booking has been cancelled',
    'Cancellation has been recorded for your booking.',
    'Booking cancelled',
    'negative',
    'Cancellation does not automatically issue a refund. Contact our resort team about any settlement.',
  ),
  BOOKING_ACCOMMODATION_CHANGED: copy(
    'Your accommodation has been updated',
    'The accommodation assignment for your booking has changed.',
    'Accommodation updated',
    'info',
    'Check your current accommodation details before your visit.',
  ),
  BOOKING_OCCUPANTS_CHANGED: copy(
    'Your guest list has been updated',
    'The guest list for your booking has been updated.',
    'Guest list updated',
    'info',
    'Review the current guest list and contact our team if a correction is needed.',
    'Review guest list',
  ),
  CHECK_IN_RECORDED: copy(
    'Welcome to Muni-Muni Resort',
    'Your check-in has been recorded. We hope you enjoy your stay.',
    'Checked in',
    'success',
    'Our resort team is here if you need help during your visit.',
  ),
  CHECK_OUT_RECORDED: copy(
    'Thank you for staying with us',
    'Your checkout has been recorded. It was a pleasure having you.',
    'Checked out',
    'info',
    'Keep your booking reference for any questions about your visit.',
  ),
  BOOKING_CHARGE_ADDED: copy(
    'A charge has been added to your booking',
    'An additional charge has been recorded for your booking.',
    'Charge added',
    'action',
    'Review your updated balance and arrange any outstanding payment with our resort team.',
    'Review booking balance',
  ),
  PAYMENT_RECORDED: copy(
    'A payment has been recorded',
    'A payment entry has been recorded against your booking.',
    'Payment recorded',
    'success',
    'This entry does not by itself mean your booking is fully paid. View your current outstanding balance.',
    'Review payment details',
  ),
  PAYMENT_VOIDED: copy(
    'A payment entry has been voided',
    'A payment entry for your booking has been voided.',
    'Payment voided',
    'negative',
    'A voided entry is no longer counted as a valid payment. Review your current booking balance.',
    'Review payment details',
  ),
  REFUND_RECORDED: copy(
    'A refund has been recorded',
    'A refund entry has been recorded for your booking.',
    'Refund recorded',
    'info',
    'This record does not confirm that funds have reached your account. Contact our team about the payout status.',
    'Review refund details',
  ),
  REFUND_VOIDED: copy(
    'A refund entry has been voided',
    'A refund entry for your booking has been voided.',
    'Refund voided',
    'negative',
    'This is a correction to the refund record. Contact our team for the current settlement details.',
    'Review refund details',
  ),
  PAYMENT_PROOF_SUBMITTED: copy(
    'Your payment proof is under review',
    'Your payment proof has been received for staff review.',
    'Proof awaiting review',
    'pending',
    'Submitting proof is not payment approval and does not confirm a booking or a fully paid balance.',
    'Check proof status',
  ),
  PAYMENT_PROOF_APPROVED: copy(
    'Your payment proof has been approved',
    'Our team has approved your submitted payment proof.',
    'Proof approved',
    'success',
    'Review the recorded payment and any remaining booking balance.',
    'View payment details',
  ),
  PAYMENT_PROOF_REJECTED: copy(
    'Your payment proof was not approved',
    'Our team could not approve your submitted payment proof.',
    'Proof rejected',
    'negative',
    'Review the current proof status and contact our team for help. Do not assume that a refund has been issued.',
    'Review proof status',
  ),
  BOOKING_REQUEST_SUBMITTED: copy(
    'We have received your booking request',
    'Your booking request and payment proof are awaiting staff review.',
    'Request awaiting review',
    'pending',
    'Your booking is not confirmed. Submitting payment proof does not mean the payment has been approved.',
    'Check request status',
  ),
  BOOKING_REQUEST_REJECTED: copy(
    'Your booking request was not approved',
    'Our team could not approve your booking request.',
    'Request rejected',
    'negative',
    'Contact our resort team about any transferred funds before paying again. Rejection does not automatically issue a refund.',
    'Review request status',
  ),
  RENTAL_PAYMENT_RECEIVED: copy(
    'Your equipment rental has been issued',
    'Your prepaid equipment rental has been issued for your visit.',
    'Rental issued',
    'success',
    'Rental payments are separate from your booking balance. Ask our team for help with the equipment.',
    'View stay details',
  ),
  RENTAL_PAYMENT_RECORDED: copy(
    'Your rental payment has been recorded',
    'A payment entry has been recorded for your equipment rental.',
    'Rental payment recorded',
    'success',
    'Rental payments are separate from booking payments. Ask our team about any remaining rental balance.',
    'View stay details',
  ),
  RENTAL_PAYMENT_VOIDED: copy(
    'A rental payment has been voided',
    'A payment entry for your equipment rental has been voided.',
    'Rental payment voided',
    'negative',
    'This entry is no longer counted as a valid rental payment. Contact our team about your rental balance.',
    'View stay details',
  ),
  RENTAL_EXTENDED: copy(
    'Your rental has been extended',
    'Your prepaid rental extension has been recorded.',
    'Rental extended',
    'success',
    'Confirm the updated return time with our resort team. Rental payments remain separate from booking payments.',
    'View stay details',
  ),
  RENTAL_CHARGE_ADDED: copy(
    'A charge has been added to your rental',
    'An additional charge has been recorded for your equipment rental.',
    'Rental charge added',
    'action',
    'Contact our resort team to review the charge and any outstanding rental balance.',
    'View stay details',
  ),
  BOOKING_CHANGE_SUBMITTED: copy(
    'Your change request has been received',
    'Your booking amendment or cancellation request is awaiting staff review.',
    'Change awaiting review',
    'pending',
    'The original booking remains in effect until staff approves a change.',
    'Check change request',
  ),
  BOOKING_CHANGE_PAYMENT_REQUIRED: copy(
    'Payment is required for your booking change',
    'Your requested booking change was approved pending an additional payment.',
    'Payment required',
    'action',
    'Submit the required payment before the deadline shown in your change request. The original booking remains in effect until payment is approved.',
    'Check change request',
  ),
  BOOKING_CHANGE_EXPIRED: copy(
    'Your booking change payment window expired',
    'The payment deadline for your requested booking change has passed.',
    'Change expired',
    'negative',
    'The original booking remains unchanged. Submit a new request if the change is still needed and the booking is eligible.',
    'View booking details',
  ),
  BOOKING_CHANGE_WITHDRAWN: copy(
    'Your change request has been withdrawn',
    'Your pending booking change request has been withdrawn.',
    'Change withdrawn',
    'info',
    'Withdrawing a request does not apply the proposed change. Review your current booking details.',
  ),
  BOOKING_CHANGE_REJECTED: copy(
    'Your change request was not approved',
    'Our team could not approve your booking change request.',
    'Change rejected',
    'negative',
    'The proposed change has not been applied. Contact our team if you need assistance.',
  ),
  BOOKING_CHANGE_SUPERSEDED: copy(
    'Your earlier request has been replaced',
    'A separate staff action has superseded your earlier booking change request.',
    'Request superseded',
    'info',
    'Review your current booking details for the result of the separate action.',
  ),
  BOOKING_AMENDED: copy(
    'Your booking has been updated',
    'An approved amendment has been applied to your booking.',
    'Booking amended',
    'success',
    'Review the updated stay details and any settlement shown on the booking website.',
  ),
  BOOKING_REVISION_HOLD: copy(
    'Our team is reviewing your booking',
    'Your booking has been placed on a revision hold for follow-up.',
    'Follow-up required',
    'action',
    'Review the update from our team and contact the resort to discuss the next steps.',
  ),
  BOOKING_REVISION_RESOLVED: copy(
    'Your booking follow-up has been resolved',
    'The revision hold on your booking has been resolved.',
    'Follow-up resolved',
    'info',
    'Review your current booking details. This notice does not by itself confirm a new payment or refund.',
  ),
} satisfies Record<GuestEmailType, EventCopy>;

export interface GuestEmailSnapshot {
  subject: string;
  body: string;
  createdAt: Date | string;
  event: { type: string; title: string };
}

const footerStart = '\n\nNotification time: ';
const footerEnd =
  '. Use your reference on the MuniMuni booking website to view current details. Contact resort staff if you have questions.';
// Human-readable V1 marker: old workers can still send a complete text email.
// Keep V1 presentation stable; future versions must retain its retry renderer.
export const GUEST_EMAIL_V1_HEADER = 'Muni-Muni Resort\n\n';
export const GUEST_EMAIL_V2_HEADER = 'Muni-Muni Beach Resort\n\n';
export const CONFIRMATION_EMAIL_V3_HEADER =
  'Muni-Muni Beach Resort\nBooking confirmation\n\n';
export const CONFIRMATION_EMAIL_V4_HEADER =
  'Muni-Muni Beach Resort\nBooking confirmation and visit guide\n\n';
const confirmationSection = '\n\nBooking details:\n';
const confirmationLabels = new Set([
  'Guest name',
  'Visit date',
  'Check-in date',
  'Check-out date',
  'Package',
  'Accommodation',
  'Guests',
  'Payment recorded',
  'Balance due',
]);

// Fits the existing 2,000-character text outbox column; no HTML is stored there.
// Rendering never re-reads mutable reservation/payment records.
export function createGuestEmailBody(message: string, createdAt: Date): string {
  return `${GUEST_EMAIL_V2_HEADER}${message}${footerStart}${createdAt.toISOString()}${footerEnd}`;
}

export function createConfirmationEmailBody(
  message: string,
  createdAt: Date,
  details: NonNullable<EmailView['details']>,
  includeVisitGuide = false,
): string {
  const footer = `${footerStart}${createdAt.toISOString()}${footerEnd}`;
  const header = includeVisitGuide
    ? CONFIRMATION_EMAIL_V4_HEADER
    : CONFIRMATION_EMAIL_V3_HEADER;
  let body = `${header}${message}${confirmationSection}`;
  for (const row of details) {
    if (!confirmationLabels.has(row.label)) continue;
    const value = row.value.replace(/\s+/gu, ' ').trim();
    if (!value) continue;
    const prefix = `${row.label}: `;
    const available = 2000 - body.length - footer.length - prefix.length - 1;
    const more = '… See booking details for more.';
    if (available <= more.length) break;
    const saved =
      value.length <= available
        ? value
        : value.slice(0, available - more.length) + more;
    body += `${prefix}${saved}\n`;
  }
  return body + footer;
}

export function guestBookingUrl(reference?: string): string {
  const url = new URL(EMAIL_BRAND.bookingUrl);
  if (reference && /^(?:MUNI|PAYREQ)-[A-F0-9]{16}$/.test(reference)) {
    // Fragments are not sent in the HTTP request or Referer header.
    url.hash = new URLSearchParams({ reference }).toString();
  }
  return url.href;
}

function snapshotDetails(snapshot: GuestEmailSnapshot) {
  const details: NonNullable<EmailView['details']> = [];
  const header = [
    CONFIRMATION_EMAIL_V4_HEADER,
    CONFIRMATION_EMAIL_V3_HEADER,
    GUEST_EMAIL_V2_HEADER,
    GUEST_EMAIL_V1_HEADER,
  ].find((value) => snapshot.body.startsWith(value));
  let message = header ? snapshot.body.slice(header.length) : snapshot.body;
  let time: Date | string = snapshot.createdAt;
  const footer = message.lastIndexOf(footerStart);
  if (footer >= 0 && message.endsWith(footerEnd)) {
    const savedTime = message.slice(
      footer + footerStart.length,
      -footerEnd.length,
    );
    if (formatNotificationTime(savedTime)) {
      time = savedTime;
      message = message.slice(0, footer);
    }
  }
  const confirmationRows: NonNullable<EmailView['details']> = [];
  if (
    (header === CONFIRMATION_EMAIL_V3_HEADER ||
      header === CONFIRMATION_EMAIL_V4_HEADER) &&
    snapshot.event.type === 'BOOKING_CONFIRMED'
  ) {
    const section = message.indexOf(confirmationSection);
    if (section >= 0) {
      for (const line of message
        .slice(section + confirmationSection.length)
        .split('\n')) {
        const separator = line.indexOf(': ');
        if (separator < 0) continue;
        const label = line.slice(0, separator);
        const value = line.slice(separator + 2).trim();
        if (confirmationLabels.has(label) && value)
          confirmationRows.push({ label, value });
      }
      message = message.slice(0, section);
    }
  }
  // Only recognize the publisher's generated grammar; arbitrary guest messages
  // remain escaped prose, never HTML, links, or authoritative payment state.
  const reference = /^([A-Z0-9]+-[A-Z0-9-]+): /.exec(message);
  if (reference) {
    details.push({
      label: snapshot.event.type.startsWith('BOOKING_REQUEST_')
        ? 'Request reference'
        : 'Booking reference',
      value: reference[1],
    });
    message = message.slice(reference[0].length);
  }
  const generatedTitle = `${snapshot.event.title.toLowerCase()}. `;
  let bookingStatus: string | undefined;
  const freeformChange =
    snapshot.event.type.startsWith('BOOKING_CHANGE_') ||
    snapshot.event.type.startsWith('BOOKING_REVISION_') ||
    snapshot.event.type === 'BOOKING_AMENDED';
  if (reference && !freeformChange && message.startsWith(generatedTitle)) {
    const remainder = message.slice(generatedTitle.length);
    const status =
      /^(Booking status|Review status|Request status|Rental status): ([a-z ]+)\.(?: |$)/.exec(
        remainder,
      );
    if (status) {
      message = remainder.slice(status[0].length);
      const value = status[2].replace(/\b\w/g, (letter) =>
        letter.toUpperCase(),
      );
      details.push({ label: status[1], value });
      if (status[1] === 'Booking status') bookingStatus = value;
      const money =
        /^(Payment|Refund) ([A-Z0-9-]+): PHP (\d+\.\d{2})\.(?: |$)/.exec(
          message,
        );
      const charge = /^Additional charge: PHP (\d+\.\d{2})\.(?: |$)/.exec(
        message,
      );
      const rental = /^Rental reference: ([A-Z0-9-]+)\.(?: |$)/.exec(message);
      if (money) {
        details.push(
          { label: `${money[1]} reference`, value: money[2] },
          { label: `${money[1]} amount`, value: formatPeso(money[3]) },
        );
        message = message.slice(money[0].length);
      } else if (charge) {
        details.push({
          label: 'Additional charge',
          value: formatPeso(charge[1]),
        });
        message = message.slice(charge[0].length);
      } else if (rental) {
        details.push({ label: 'Rental reference', value: rental[1] });
        message = message.slice(rental[0].length);
      }
    }
  }
  details.push(...confirmationRows);
  const notificationTime = formatNotificationTime(time);
  if (notificationTime)
    details.push({ label: 'Notification time', value: notificationTime });
  return {
    details,
    message: message.trim(),
    bookingStatus,
    reference: reference?.[1],
  };
}

export function renderGuestNotification(snapshot: GuestEmailSnapshot) {
  const config = Object.hasOwn(GUEST_EMAIL_COPY, snapshot.event.type)
    ? (GUEST_EMAIL_COPY as Record<string, EventCopy>)[snapshot.event.type]
    : undefined;
  const parsed = snapshotDetails(snapshot);
  const visitReminders =
    snapshot.event.type === 'BOOKING_CONFIRMED' &&
    snapshot.body.startsWith(CONFIRMATION_EMAIL_V4_HEADER);
  let details = parsed.details;
  if (visitReminders) {
    const count = details.find((row) => row.label === 'Guests')?.value;
    const name = details.find((row) => row.label === 'Guest name');
    details = details
      .filter(
        (row) =>
          !['Booking status', 'Notification time'].includes(row.label) &&
          !(name && row.label === 'Guests'),
      )
      .map((row) =>
        row.label === 'Guest name' && count
          ? {
              ...row,
              value: `${row.value} · ${count} ${count === '1' ? 'guest' : 'guests'}`,
            }
          : row,
      );
    // Store money before long room lists, but display the stay before money.
    const accommodation = details.find((row) => row.label === 'Accommodation');
    if (accommodation) {
      details = details.filter((row) => row !== accommodation);
      const paymentIndex = details.findIndex(
        (row) => row.label === 'Payment recorded',
      );
      details.splice(
        paymentIndex < 0 ? details.length : paymentIndex,
        0,
        accommodation,
      );
    }
  }
  const bookingUrl =
    snapshot.body.startsWith(GUEST_EMAIL_V2_HEADER) ||
    snapshot.body.startsWith(CONFIRMATION_EMAIL_V3_HEADER) ||
    snapshot.body.startsWith(CONFIRMATION_EMAIL_V4_HEADER)
      ? guestBookingUrl(parsed.reference)
      : EMAIL_BRAND.bookingUrl;
  return renderEmail({
    subject: snapshot.subject, // Retain existing subject contracts for all queued deliveries.
    title: config?.title ?? snapshot.event.title,
    preview: config?.preview ?? 'An update from Muni-Muni Resort.',
    intro: config?.preview ?? 'Please review the update below.',
    tone:
      snapshot.event.type === 'BOOKING_STATUS_CHANGED' &&
      parsed.bookingStatus === 'Cancelled'
        ? 'negative'
        : (config?.tone ?? 'info'),
    status:
      snapshot.event.type === 'BOOKING_STATUS_CHANGED' && parsed.bookingStatus
        ? `Booking ${parsed.bookingStatus.toLowerCase()}`
        : (config?.status ?? 'Resort update'),
    message: parsed.message,
    details,
    notice: visitReminders ? undefined : config?.notice,
    visitReminders,
    cta: config
      ? {
          label: config.cta,
          url: bookingUrl,
          referencePrefilled: bookingUrl !== EMAIL_BRAND.bookingUrl,
        }
      : undefined,
  });
}

export function guestDeliveryContent(snapshot: GuestEmailSnapshot) {
  // Do not change the provider payload of previously attempted legacy messages.
  return snapshot.body.startsWith(GUEST_EMAIL_V1_HEADER) ||
    snapshot.body.startsWith(GUEST_EMAIL_V2_HEADER) ||
    snapshot.body.startsWith(CONFIRMATION_EMAIL_V3_HEADER) ||
    snapshot.body.startsWith(CONFIRMATION_EMAIL_V4_HEADER)
    ? renderGuestNotification(snapshot)
    : { text: snapshot.body };
}

export function renderBookingOtp(otp: string) {
  return renderEmail({
    subject: 'MuniMuni booking management code',
    preview: 'Your booking management code expires in 10 minutes.',
    title: 'Your booking management code',
    status: 'Secure booking access',
    tone: 'info',
    intro: 'Enter this code on the booking page where you requested it.',
    code: otp,
    notice:
      'This code expires in 10 minutes. Do not share it with anyone. If you did not request this code, you can ignore this email.',
  });
}
