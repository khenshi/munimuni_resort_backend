// Local rendering only. Does not load .env, initialize Nest/Prisma, or send email.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const {
  GUEST_EMAIL_COPY,
  createGuestEmailBody,
  createConfirmationEmailBody,
  renderBookingOtp,
  renderGuestNotification,
} = require('../dist/notifications/email/guest-email.js');
const {
  EMAIL_BRAND,
  escapeHtml,
} = require('../dist/notifications/email/email-layout.js');
// Embed the bundled logo in previews so file:// and sandboxed frames work offline.
// Delivered emails continue to use the configured public HTTPS image URL.
const previewLogo = await readFile(
  new URL('./assets/email-logo.png', import.meta.url),
);
EMAIL_BRAND.logoUrl = `data:image/png;base64,${previewLogo.toString('base64')}`;
const directory = new URL('../.tmp/email-previews/', import.meta.url);
await mkdir(directory, { recursive: true });
const time = new Date('2026-10-23T08:15:00.000Z');
const titles = {
  BOOKING_CONFIRMED: 'Booking confirmed',
  BOOKING_STATUS_CHANGED: 'Booking status changed',
  BOOKING_CANCELLED: 'Booking cancelled',
  BOOKING_ACCOMMODATION_CHANGED: 'Booking accommodation changed',
  BOOKING_OCCUPANTS_CHANGED: 'Booking occupants updated',
  CHECK_IN_RECORDED: 'Check-in recorded',
  CHECK_OUT_RECORDED: 'Checkout recorded',
  BOOKING_CHARGE_ADDED: 'Booking charge added',
  PAYMENT_RECORDED: 'Payment recorded',
  PAYMENT_VOIDED: 'Payment voided',
  REFUND_RECORDED: 'Refund recorded',
  REFUND_VOIDED: 'Refund voided',
  PAYMENT_PROOF_SUBMITTED: 'Payment proof awaiting review',
  PAYMENT_PROOF_APPROVED: 'Payment proof approved',
  PAYMENT_PROOF_REJECTED: 'Payment proof rejected',
  BOOKING_REQUEST_SUBMITTED: 'Booking request received',
  BOOKING_REQUEST_REJECTED: 'Booking request rejected',
  RENTAL_PAYMENT_RECEIVED: 'Rental payment received',
  RENTAL_PAYMENT_RECORDED: 'Rental payment recorded',
  RENTAL_PAYMENT_VOIDED: 'Rental payment voided',
  RENTAL_EXTENDED: 'Rental extension payment received',
  RENTAL_CHARGE_ADDED: 'Rental charge added',
};
const changeMessages = {
  BOOKING_CHANGE_SUBMITTED:
    'Your date-change request has been recorded. The original booking remains in effect until staff approval.',
  BOOKING_CHANGE_WITHDRAWN: 'Your date-change request has been withdrawn.',
  BOOKING_CHANGE_REJECTED:
    'Your date-change request was not approved. Contact our team for assistance.',
  BOOKING_CHANGE_SUPERSEDED:
    'Staff resolved your booking through a separate action.',
  BOOKING_AMENDED:
    'Your approved stay dates have been updated. Please review your revised booking.',
  BOOKING_REVISION_HOLD:
    'Please contact our team to discuss your requested change.',
  BOOKING_REVISION_RESOLVED: 'Your booking follow-up has been resolved.',
};
function fixture(type) {
  const title = titles[type] ?? type.toLowerCase().replaceAll('_', ' ');
  let reference = 'MUNI-A1B2C3D4E5F60708';
  let statusLabel = 'Booking status';
  let status = 'confirmed';
  let suffix = '';
  if (type.startsWith('PAYMENT_PROOF_')) {
    statusLabel = 'Review status';
    status = type.endsWith('APPROVED')
      ? 'approved'
      : type.endsWith('REJECTED')
        ? 'rejected'
        : 'pending review';
  } else if (type.startsWith('BOOKING_REQUEST_')) {
    reference = 'PAYREQ-FEDCBA9876543210';
    statusLabel = 'Request status';
    status = type.endsWith('REJECTED') ? 'rejected' : 'pending review';
    if (type === 'BOOKING_REQUEST_SUBMITTED')
      suffix =
        ' Payment proof is awaiting review; your booking is not confirmed.';
  } else if (type.startsWith('RENTAL_')) {
    statusLabel = 'Rental status';
    status = 'issued';
    suffix = ' Rental reference: RENT-A1B2C3D4.';
  } else if (type === 'CHECK_IN_RECORDED') status = 'checked in';
  else if (type === 'CHECK_OUT_RECORDED') status = 'checked out';
  else if (type === 'BOOKING_CANCELLED') status = 'cancelled';
  if (['PAYMENT_RECORDED', 'PAYMENT_VOIDED'].includes(type))
    suffix = ' Payment PAY-A1B2C3D4: PHP 1250.50.';
  if (type.startsWith('REFUND_')) suffix = ' Refund RF-A1B2C3D4: PHP 500.00.';
  if (type === 'BOOKING_CHARGE_ADDED')
    suffix = ' Additional charge: PHP 250.00.';
  const message = changeMessages[type]
    ? `${reference}: ${changeMessages[type]}`
    : `${reference}: ${title.toLowerCase()}. ${statusLabel}: ${status}.${suffix}`;
  return {
    subject: `MuniMuni: ${title}`,
    body:
      type === 'BOOKING_CONFIRMED'
        ? createConfirmationEmailBody(
            message,
            time,
            [
              { label: 'Guest name', value: 'Alex Santos' },
              {
                label: 'Check-in date',
                value: 'November 20, 2026 · 2:00 PM',
              },
              {
                label: 'Check-out date',
                value: 'November 22, 2026 · 12:00 PM',
              },
              { label: 'Guests', value: '4' },
              { label: 'Payment recorded', value: 'PHP 3,000.00' },
              { label: 'Balance due', value: 'PHP 3,000.00' },
              {
                label: 'Accommodation',
                value: 'Ocean Villa × 1',
              },
            ],
            true,
          )
        : createGuestEmailBody(message, time),
    createdAt: time,
    event: { type, title },
  };
}
const previews = Object.keys(GUEST_EMAIL_COPY).map((type) => ({
  name: type.toLowerCase(),
  email: renderGuestNotification(fixture(type)),
}));
previews.push({
  name: 'booking_management_otp',
  email: renderBookingOtp('001234'),
});
previews.push({
  name: 'sparse_snapshot',
  email: renderGuestNotification({
    subject: 'MuniMuni: Booking confirmed',
    body: createGuestEmailBody('Your booking is confirmed.', time),
    createdAt: time,
    event: { type: 'BOOKING_CONFIRMED', title: 'Booking confirmed' },
  }),
});
previews.push({
  name: 'long_reference',
  email: renderGuestNotification({
    ...fixture('BOOKING_AMENDED'),
    body: createGuestEmailBody(
      `MUNI-${'A'.repeat(96)}: Your requested change is recorded.\nPlease contact our team if you need help.`,
      time,
    ),
  }),
});

for (const { name, email } of previews) {
  await writeFile(new URL(`${name}.html`, directory), email.html, 'utf8');
  await writeFile(
    new URL(`${name}.txt`, directory),
    `Subject: ${email.subject}\nPreview: ${email.preview}\n\n${email.text}`,
    'utf8',
  );
}
const e = escapeHtml;
const index = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Muni-Muni email previews</title>
<style>body{margin:0;background:#f8f6ed;color:#162033;font:16px/1.5 Arial,sans-serif}main{max-width:1200px;padding:32px 20px;margin:auto}h1,h2{font-family:Georgia,serif;font-weight:normal}a{color:#1470af}section{margin:48px 0}.views{display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap}.views>div{max-width:100%}iframe{display:block;border:1px solid #d6d8da;background:white;max-width:100%}.desktop{width:660px;height:1250px}.mobile{width:375px;height:1250px}nav{display:flex;flex-wrap:wrap;gap:8px 18px}nav a{font-size:13px}small{display:block;color:#526170}</style></head><body><main><h1>Muni-Muni Resort email previews</h1><p>Local fixtures only. No messages are sent. Desktop and 375px mobile views use the same HTML sent by the worker. Images and external fonts are not required.</p><nav>${previews.map(({ name }) => `<a href="#${name}">${e(name.replaceAll('_', ' '))}</a>`).join('')}</nav>
${previews.map(({ name, email }) => `<section id="${name}"><h2>${e(email.subject)}</h2><p>${e(email.preview)}</p><p><a href="${name}.html">Standalone HTML</a> &middot; <a href="${name}.txt">Plain text</a></p><div class="views"><div><small>Desktop &middot; 660px viewport / 600px email</small><iframe loading="lazy" sandbox title="${e(name)} desktop" class="desktop" src="${name}.html"></iframe></div><div><small>Mobile &middot; 375px viewport</small><iframe loading="lazy" sandbox title="${e(name)} mobile" class="mobile" src="${name}.html"></iframe></div></div></section>`).join('')}
</main></body></html>`;
await writeFile(new URL('index.html', directory), index, 'utf8');
process.stdout.write(
  `Rendered ${previews.length} local email previews: ${fileURLToPath(new URL('index.html', directory))}\n`,
);
