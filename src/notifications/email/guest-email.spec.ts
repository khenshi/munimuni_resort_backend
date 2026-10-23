import { NOTIFICATION_TYPES } from '../notifications.constants';
import {
  GUEST_EMAIL_COPY,
  GUEST_EMAIL_V1_HEADER,
  GUEST_EMAIL_V2_HEADER,
  createGuestEmailBody,
  createConfirmationEmailBody,
  guestDeliveryContent,
  guestBookingUrl,
  renderBookingOtp,
  renderGuestNotification,
} from './guest-email';
import {
  EMAIL_BRAND,
  formatNotificationTime,
  formatPeso,
  renderEmail,
  safeEmailUrl,
} from './email-layout';
import {
  confirmationDetails,
  confirmationVisitDetails,
} from './confirmation-details';
import { Prisma } from '../../generated/prisma/client';

const now = new Date('2026-10-23T08:15:00.000Z');
const snapshot = {
  subject: 'MuniMuni: Booking confirmed',
  body: createGuestEmailBody(
    'MUNI-A1B2C3D4E5F60708: booking confirmed. Booking status: confirmed.',
    now,
  ),
  createdAt: now,
  event: { type: 'BOOKING_CONFIRMED', title: 'Booking confirmed' },
};

describe('Branded guest emails', () => {
  const confirmedBooking = {
    contactFirstName: 'Alex',
    contactLastName: 'Santos',
    packageName: 'Family Overnight Escape',
    packageType: 'OVERNIGHT' as const,
    startDate: new Date('2026-11-20T00:00:00Z'),
    endDate: new Date('2026-11-22T00:00:00Z'),
    accommodationRequirements: [
      {
        accommodationTypeName: 'Ocean Villa',
        quantity: 1,
        unitAssignments: [
          { accommodationUnit: { name: 'Villa One', code: 'VILLA-01' } },
        ],
      },
    ],
  };

  const visitBooking = {
    ...confirmedBooking,
    guestCount: 4,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    totalAmount: new Prisma.Decimal('6000.00'),
    payments: [
      { amount: new Prisma.Decimal('3000.00'), voidedAt: null, refunds: [] },
    ],
    additionalCharges: [],
    financialAdjustments: [],
    settlements: [],
  };

  function renderVisit(
    booking: Parameters<typeof confirmationVisitDetails>[0] = visitBooking,
  ) {
    const body = createConfirmationEmailBody(
      'MUNI-A1B2C3D4E5F60708: booking confirmed. Booking status: confirmed.',
      now,
      confirmationVisitDetails(booking),
      true,
    );
    return { body, ...renderGuestNotification({ ...snapshot, body }) };
  }

  it('keeps the stay compact and adds directions, policies and changes help in both formats', () => {
    const result = renderVisit();
    for (const content of [result.html, result.text]) {
      expect(content).not.toMatch(/\(Philippine time\)|Villa One|VILLA-01/);
      expect(content).toContain('Ocean Villa × 1');
      for (const value of [
        'Alex Santos · 4 guests',
        '2:00 PM',
        '12:00 PM',
        'PHP 3,000.00',
        'Before your visit',
        EMAIL_BRAND.address,
        EMAIL_BRAND.directionsUrl,
        EMAIL_BRAND.policiesUrl,
        'before check-in',
        'staff approval',
      ]) {
        expect(content).toContain(value);
      }
    }
    expect(result.text).toContain('Payment recorded: PHP 3,000.00');
    expect(result.text).toContain('Balance due: PHP 3,000.00');
    expect(result.text).not.toMatch(
      /Booking status:|Notification time:|Package:|Guests:/,
    );
    expect(result.text.indexOf('Accommodation:')).toBeLessThan(
      result.text.indexOf('Payment recorded:'),
    );
    expect(
      guestDeliveryContent({ ...snapshot, body: result.body }),
    ).toHaveProperty('html', result.html);
  });

  it('uses saved day-tour visit hours without an overnight checkout row', () => {
    const result = renderVisit({
      ...visitBooking,
      packageType: 'DAY_TOUR',
      checkInTime: '08:00',
      checkOutTime: '17:00',
      accommodationRequirements: [],
    });
    expect(result.text).toContain(
      'Visit date: November 20, 2026 · 8:00 AM–5:00 PM',
    );
    expect(result.text).not.toContain('Check-out date:');
    expect(result.html).not.toContain('(Philippine time)');
    expect(result.text).not.toContain('(Philippine time)');
  });

  it('shows zero remaining balance only when the recorded ledger is fully paid', () => {
    const result = renderVisit({
      ...visitBooking,
      payments: [
        { amount: new Prisma.Decimal('6000.00'), voidedAt: null, refunds: [] },
      ],
    });
    expect(result.text).toContain('Payment recorded: PHP 6,000.00');
    expect(result.text).toContain('Balance due: PHP 0.00');
  });

  it('retains existing ledger semantics for voided payments, refunds, charges and adjustments', () => {
    const details = confirmationVisitDetails({
      ...visitBooking,
      payments: [
        {
          amount: new Prisma.Decimal('3000.00'),
          voidedAt: null,
          refunds: [{ amount: new Prisma.Decimal('500.00'), voidedAt: null }],
        },
        { amount: new Prisma.Decimal('1000.00'), voidedAt: now, refunds: [] },
      ],
      additionalCharges: [{ subtotal: new Prisma.Decimal('200.00') }],
      financialAdjustments: [{ amount: new Prisma.Decimal('-100.00') }],
    });
    expect(details).toContainEqual({
      label: 'Payment recorded',
      value: 'PHP 3,000.00',
    });
    expect(details).toContainEqual({
      label: 'Balance due',
      value: 'PHP 3,600.00',
    });
  });

  it('preserves payment and schedule rows when a room list exceeds the outbox budget', () => {
    const result = renderVisit({
      ...visitBooking,
      accommodationRequirements: [
        {
          ...confirmedBooking.accommodationRequirements[0],
          accommodationTypeName: 'Ocean Villa '.repeat(500),
        },
      ],
    });
    expect(result.body.length).toBeLessThanOrEqual(2000);
    expect(result.text).toContain('Balance due: PHP 3,000.00');
    expect(result.text).toContain('Check-out date: November 22, 2026');
    expect(result.text).toContain('See booking details for more.');
  });

  it('does not invent missing financial data or invalid saved times', () => {
    const result = renderVisit({
      ...visitBooking,
      totalAmount: undefined,
      payments: undefined,
      checkInTime: '25:00',
      checkOutTime: 'invalid',
    } as unknown as typeof visitBooking);
    expect(result.text).not.toMatch(
      /Payment recorded:|Balance due:|25:00|invalid/,
    );
    expect(result.text).toContain('Check-in date: November 20, 2026');
  });

  it('shows the confirmation guest, booked dates and assigned accommodation in HTML and text', () => {
    const body = createConfirmationEmailBody(
      'MUNI-A1B2C3D4E5F60708: booking confirmed. Booking status: confirmed.',
      now,
      confirmationDetails(confirmedBooking),
    );
    const rendered = guestDeliveryContent({ ...snapshot, body });
    expect(rendered).toHaveProperty('html');
    const result = renderGuestNotification({ ...snapshot, body });
    for (const content of [result.html, result.text]) {
      for (const value of [
        'Guest name',
        'Alex Santos',
        'Check-in date',
        'November 20, 2026',
        'Check-out date',
        'November 22, 2026',
        'Ocean Villa × 1 — Villa One (VILLA-01)',
      ])
        expect(content).toContain(value);
    }
    expect(result.text).toContain('Your reference will be filled in.');
    expect(result.html).not.toContain('Booking details:<br>');
    expect(result.text).not.toContain('Before your visit');
    expect(result.html).not.toContain(EMAIL_BRAND.policiesUrl);
  });

  it('uses one visit date for day tours and does not invent an accommodation', () => {
    const details = confirmationDetails({
      ...confirmedBooking,
      packageType: 'DAY_TOUR',
      packageName: 'Day Tour',
      accommodationRequirements: [],
    });
    const body = createConfirmationEmailBody(
      'MUNI-A1B2C3D4E5F60708: booking confirmed. Booking status: confirmed.',
      now,
      details,
    );
    const result = renderGuestNotification({ ...snapshot, body });
    expect(result.text).toContain('Visit date: November 20, 2026');
    expect(result.text).toContain('Package: Day Tour');
    expect(result.text).not.toMatch(/Check-out date:|Accommodation:/);
  });

  it('escapes confirmation fields and prevents embedded newlines from adding fake rows', () => {
    const details = confirmationDetails({
      ...confirmedBooking,
      contactFirstName: '<b>Alex</b>\nPrivate note: secret',
    });
    const body = createConfirmationEmailBody(
      'MUNI-A1B2C3D4E5F60708: booking confirmed. Booking status: confirmed.',
      now,
      details,
    );
    const result = renderGuestNotification({ ...snapshot, body });
    expect(result.html).toContain('&lt;b&gt;Alex&lt;/b&gt;');
    expect(result.html).not.toContain('<b>Alex</b>');
    expect(body).not.toContain('\nPrivate note:');
  });

  it('keeps long accommodation snapshots within the existing outbox limit without dropping the reference or guest', () => {
    const body = createConfirmationEmailBody(
      'MUNI-A1B2C3D4E5F60708: booking confirmed. Booking status: confirmed.',
      now,
      [
        { label: 'Guest name', value: 'Alex Santos' },
        { label: 'Accommodation', value: 'Ocean Villa × 1; '.repeat(400) },
      ],
    );
    expect(body.length).toBeLessThanOrEqual(2000);
    const result = renderGuestNotification({ ...snapshot, body });
    expect(result.text).toContain('Alex Santos');
    expect(result.text).toContain('See booking details for more.');
    expect(result.text).toContain('#reference=MUNI-A1B2C3D4E5F60708');
  });
  it.each(['MUNI-A1B2C3D4E5F60708', 'PAYREQ-A1B2C3D4E5F60708'])(
    'prefills only the saved booking/request reference %s through a fragment',
    (reference) => {
      const url = guestBookingUrl(reference);
      expect(new URL(url).search).toBe('');
      expect(
        new URLSearchParams(new URL(url).hash.slice(1)).get('reference'),
      ).toBe(reference);
      const result = renderGuestNotification({
        ...snapshot,
        body: createGuestEmailBody(`${reference}: Saved update.`, now),
      });
      expect(result.html).toContain(`href="${url}"`);
      expect(result.text).toContain(url);
      expect(result.text).toContain('Your reference will be filled in.');
    },
  );
  it.each([undefined, 'MUNI-TEST', 'RENT-A1B2C3D4E5F60708', 'MUNI-<script>'])(
    'keeps the manual entry link for unsupported reference %s',
    (reference) => {
      expect(guestBookingUrl(reference)).toBe(EMAIL_BRAND.bookingUrl);
    },
  );
  it('covers exactly the guest events, excluding staff-only notification types', () => {
    const staffOnly = [
      'BOOKING_ASSIGNMENT_REQUIRED',
      'BOOKING_REQUEST_APPROVED',
      'BOOKING_REQUEST_ACCOMMODATION_CHANGED',
      'TASK_ASSIGNED',
      'TASK_UNASSIGNED',
      'SCHEDULE_PUBLISHED',
      'DUTY_RELEASED',
    ];
    expect(Object.keys(GUEST_EMAIL_COPY).sort()).toEqual(
      NOTIFICATION_TYPES.filter((type) => !staffOnly.includes(type)).sort(),
    );
  });

  it.each(Object.keys(GUEST_EMAIL_COPY))(
    'renders subject, preview, HTML and matching text for %s',
    (type) => {
      const result = renderGuestNotification({
        ...snapshot,
        event: { type, title: 'Saved event title' },
        subject: `Saved subject: ${type}`,
      });
      const config = (
        GUEST_EMAIL_COPY as Record<
          string,
          {
            title: string;
            preview: string;
            status: string;
            notice: string;
            cta: string;
          }
        >
      )[type];
      expect(result.subject).toBe(`Saved subject: ${type}`);
      expect(result.preview).toBe(config.preview);
      for (const field of [
        config.title,
        config.preview,
        config.status,
        config.notice,
        config.cta,
        EMAIL_BRAND.bookingUrl,
        EMAIL_BRAND.supportEmail,
      ]) {
        expect(result.text).toContain(field);
        expect(result.html).toContain(field.replaceAll('&', '&amp;'));
      }
      expect(result.html).toContain('<html lang="en">');
      expect(result.html).toContain('role="presentation"');
      expect(result.html).toContain('max-width:600px');
      expect(result.html).toContain('<!--[if mso]>');
      expect(result.html).toContain(EMAIL_BRAND.headerName);
      expect(result.html).toContain(`src="${EMAIL_BRAND.logoUrl}"`);
      expect(result.html).toContain(`alt="${EMAIL_BRAND.headerName} logo"`);
      expect(result.html).not.toMatch(/<script|<iframe|<link|undefined|\{\{/);
    },
  );

  it('renders the saved reference, booking state and Philippine notification time without reading current bookings', () => {
    const result = renderGuestNotification(snapshot);
    expect(result.text).toContain('Booking reference: MUNI-A1B2C3D4E5F60708');
    expect(result.text).toContain('Booking status: Confirmed');
    expect(result.text).toContain('4:15 PM (Philippine time)');
    expect(result.text).not.toContain('2026-10-23T08:15:00');
    expect(result.html).not.toContain('booking confirmed. Booking status:');
    expect(result.text).not.toMatch(
      /Guest name:|Check-in date:|Accommodation:/,
    );
  });

  it('versions new snapshots while keeping complete plain text for old workers', () => {
    expect(createGuestEmailBody('Saved message.', now)).toBe(
      `${GUEST_EMAIL_V2_HEADER}Saved message.\n\nNotification time: 2026-10-23T08:15:00.000Z. Use your reference on the MuniMuni booking website to view current details. Contact resort staff if you have questions.`,
    );
  });

  it('selects HTML only for versioned snapshots and preserves exact legacy retry content', () => {
    expect(guestDeliveryContent(snapshot)).toHaveProperty('html');
    expect(
      guestDeliveryContent({ ...snapshot, body: 'Old text snapshot.' }),
    ).toEqual({ text: 'Old text snapshot.' });
    expect(createGuestEmailBody('x'.repeat(1000), now).length).toBeLessThan(
      2000,
    );
  });

  it('retains manual-entry links for queued V1 retries', () => {
    const previous = {
      ...snapshot,
      body: snapshot.body.replace(GUEST_EMAIL_V2_HEADER, GUEST_EMAIL_V1_HEADER),
    };
    const result = guestDeliveryContent(previous);
    expect(result).toHaveProperty('html');
    expect(result.text).toContain(
      'Enter your reference on the booking website.',
    );
    expect(result.text).not.toContain('#reference=');
  });

  it('keeps payment review, approval, recorded payment and booking settlement distinct', () => {
    const render = (type: string, title: string, message: string) =>
      renderGuestNotification({
        ...snapshot,
        event: { type, title },
        body: createGuestEmailBody(message, now),
      });
    const pending = render(
      'PAYMENT_PROOF_SUBMITTED',
      'Payment proof awaiting review',
      'MUNI-TEST: payment proof awaiting review. Review status: pending review.',
    );
    expect(pending.text).toContain('Review status: Pending Review');
    expect(pending.text).toContain('Submitting proof is not payment approval');
    expect(pending.html).not.toContain('Booking status</td>');
    const request = render(
      'BOOKING_REQUEST_SUBMITTED',
      'Booking request received',
      'REQ-TEST: booking request received. Request status: pending review. Payment proof is awaiting review; your booking is not confirmed.',
    );
    expect(request.text).toContain('Request reference: REQ-TEST');
    expect(request.text).toContain('Your booking is not confirmed');
    const approved = render(
      'PAYMENT_PROOF_APPROVED',
      'Payment proof approved',
      'MUNI-TEST: payment proof approved. Review status: approved.',
    );
    expect(approved.text).toContain('Proof approved');
    expect(approved.text).toContain('any remaining booking balance');
    const payment = render(
      'PAYMENT_RECORDED',
      'Payment recorded',
      'MUNI-TEST: payment recorded. Booking status: confirmed. Payment PAY-TEST: PHP 1250.50.',
    );
    expect(payment.text).toContain('Payment amount: PHP 1,250.50');
    expect(payment.text).toContain('Payment reference: PAY-TEST');
    expect(payment.text).toContain(
      'does not by itself mean your booking is fully paid',
    );
    expect(payment.text).toContain('Booking status: Confirmed');
    const refund = render(
      'REFUND_RECORDED',
      'Refund recorded',
      'MUNI-TEST: refund recorded. Booking status: cancelled. Refund RF-TEST: PHP 9007199254740993.01.',
    );
    expect(refund.text).toContain('PHP 9,007,199,254,740,993.01');
    expect(refund.text).toContain('does not confirm that funds have reached');
  });

  it('shows added charges and rental state without implying booking settlement', () => {
    const charge = renderGuestNotification({
      ...snapshot,
      event: { type: 'BOOKING_CHARGE_ADDED', title: 'Booking charge added' },
      body: 'MUNI-TEST: booking charge added. Booking status: confirmed. Additional charge: PHP 250.00.',
    });
    expect(charge.text).toContain('Additional charge: PHP 250.00');
    const rental = renderGuestNotification({
      ...snapshot,
      event: { type: 'RENTAL_PAYMENT_VOIDED', title: 'Rental payment voided' },
      body: 'MUNI-TEST: rental payment voided. Rental status: issued. Rental reference: RENT-TEST.',
    });
    expect(rental.text).toContain('Rental reference: RENT-TEST');
    expect(rental.text).toContain('Rental status: Issued');
    expect(rental.text).toContain(
      'no longer counted as a valid rental payment',
    );
    expect(rental.text).not.toContain('Booking status:');
  });

  it('derives a status-change badge only from the generated booking status', () => {
    const result = renderGuestNotification({
      ...snapshot,
      event: {
        type: 'BOOKING_STATUS_CHANGED',
        title: 'Booking status changed',
      },
      body: 'MUNI-TEST: booking status changed. Booking status: checked in.',
    });
    expect(result.text).toContain('Booking checked in');
    expect(result.text).not.toContain('Booking confirmed');
  });

  it('escapes every dynamic string and never turns guest-supplied URLs into links', () => {
    const malicious =
      '<img src=x onerror="alert(1)"> & \'hello\' https://evil.example';
    const result = renderGuestNotification({
      ...snapshot,
      subject: malicious,
      event: { type: 'BOOKING_AMENDED', title: malicious },
      body: `MUNI-TEST: ${malicious}`,
    });
    expect(result.html).toContain('&lt;img');
    expect(result.html).not.toContain('<img src=x');
    expect(result.html.match(/<img\b/g)).toHaveLength(1);
    expect(result.html).not.toContain('href="https://evil.example');
    expect(result.text).toContain(malicious);
  });

  it('retains unrecognized/older messages instead of guessing missing data', () => {
    const body =
      'A legacy message without structured booking data.\nPlease contact us.';
    const result = renderGuestNotification({
      ...snapshot,
      event: { type: 'FUTURE_EVENT', title: 'Resort update' },
      body,
      createdAt: 'invalid date',
    });
    expect(result.text).toContain(body);
    expect(result.text).not.toContain('Booking reference:');
    expect(result.html).not.toContain('Notification time');
    expect(result.html).not.toContain('class="cta"');
  });

  it('keeps contact-change guest messages intact, including long references and multiline text', () => {
    const message =
      'Your dates have changed.\nPlease review the revised booking.';
    const result = renderGuestNotification({
      ...snapshot,
      event: { type: 'BOOKING_AMENDED', title: 'booking amended' },
      body: `MUNI-${'A'.repeat(100)}: ${message}`,
    });
    expect(result.text).toContain(message);
    expect(result.html).toContain('Your dates have changed.<br>');
    expect(result.html).toContain('overflow-wrap:anywhere');
  });

  it('renders a focused OTP with leading zeroes and no booking/financial data or action link', () => {
    const result = renderBookingOtp('001234');
    for (const content of [result.text, result.html]) {
      expect(content).toContain('001234');
      expect(content).toContain('10 minutes');
      expect(content).toContain('Do not share');
      expect(content).not.toMatch(/Booking reference|Payment amount|MUNI-TEST/);
    }
    expect(result.preview).not.toContain('001234');
    expect(result.html).not.toContain('class="cta"');
  });

  it('uses the same content for retries rather than the clock at rendering time', () => {
    expect(renderGuestNotification(snapshot)).toEqual(
      renderGuestNotification(snapshot),
    );
  });
});

describe('Email presentation helpers', () => {
  it.each([
    'javascript:alert(1)',
    'data:text/html,hi',
    'http://example.com',
    '//example.com',
    'https://user:pass@example.com',
    'not a url',
  ])('omits unsafe CTA %s', (url) => {
    expect(safeEmailUrl(url)).toBeUndefined();
    const result = renderEmail({
      subject: 'Update',
      title: 'Update',
      preview: 'Update',
      status: 'Info',
      tone: 'info',
      intro: 'Hello',
      details: [{ label: 'Absent', value: '' }],
      cta: { label: 'Unsafe', url },
    });
    expect(result.html).not.toContain('class="cta"');
    expect(result.text).not.toContain('Unsafe');
    expect(result.html).not.toContain('Absent');
  });
  it('formats money exactly and omits invalid times', () => {
    expect(formatPeso('1234567.80')).toBe('PHP 1,234,567.80');
    expect(formatNotificationTime('invalid')).toBeUndefined();
    expect(safeEmailUrl(EMAIL_BRAND.bookingUrl)).toBe(EMAIL_BRAND.bookingUrl);
  });
});
