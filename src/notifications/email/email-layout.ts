export type EmailTone = 'success' | 'pending' | 'action' | 'negative' | 'info';

// Matches the customer site's sand-soft, sand, ink and ocean tokens.
export const EMAIL_BRAND = {
  name: 'Muni-Muni Resort',
  headerName: 'Muni-Muni Beach Resort',
  logoUrl: 'https://munimuni-resort.vercel.app/assets/logo-BsD_0C6v.png',
  bookingUrl: 'https://munimuni-resort.vercel.app/manage-booking',
  supportEmail: 'munimuni.resort@gmail.com',
  address: 'Brgy. Tagbay, Samal Island, 8119 Davao del Norte',
  directionsUrl: 'https://maps.app.goo.gl/Ukzys2Q58NGMzrad7',
  policiesUrl: 'https://munimuni-resort.vercel.app/policies',
  colors: {
    background: '#f8f6ed',
    sand: '#e8d7b7',
    ink: '#162033',
    ocean: '#1470af',
    muted: '#526170',
  },
} as const;

const tones: Record<EmailTone, { color: string; background: string }> = {
  success: { color: '#285b43', background: '#edf5ee' },
  pending: { color: '#795611', background: '#fcf5df' },
  action: { color: '#854512', background: '#fff0df' },
  negative: { color: '#913e42', background: '#faeeee' },
  info: { color: '#205c72', background: '#edf5f7' },
};

export interface EmailView {
  subject: string;
  preview: string;
  title: string;
  status: string;
  tone: EmailTone;
  intro: string;
  message?: string;
  details?: { label: string; value: string }[];
  notice?: string;
  visitReminders?: boolean;
  cta?: { label: string; url: string; referencePrefilled?: boolean };
  code?: string;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

// Links are presentation config, never inferred from guest messages or references.
export function safeEmailUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return;
    return url.href;
  } catch {
    return;
  }
}

export function formatNotificationTime(
  value: Date | string,
): string | undefined {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return;
  return `${new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)} (Philippine time)`;
}

// Group a canonical decimal string without converting authoritative money to float.
export function formatPeso(value: string): string {
  if (!/^\d+\.\d{2}$/.test(value)) return value;
  const [whole, fraction] = value.split('.');
  return `PHP ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}

export function renderEmail(view: EmailView) {
  const e = escapeHtml;
  const c = EMAIL_BRAND.colors;
  const tone = tones[view.tone];
  const details = (view.details ?? []).filter((row) => row.value.trim());
  const ctaUrl = view.cta && safeEmailUrl(view.cta.url);
  const cta = view.cta && ctaUrl ? { ...view.cta, url: ctaUrl } : undefined;
  const ctaHint = cta?.referencePrefilled
    ? 'Your reference will be filled in. Select View status to see your current details. Keep this link and your reference private.'
    : 'Enter your reference on the booking website. Keep your reference private.';
  const paragraph = (value: string) => e(value).replace(/\r?\n/g, '<br>');
  const directionsUrl = safeEmailUrl(EMAIL_BRAND.directionsUrl);
  const policiesUrl = safeEmailUrl(EMAIL_BRAND.policiesUrl);
  const balanceReminder =
    'Please settle any remaining balance before check-in.';
  const changesReminder =
    'Need to change or cancel? Contact our team before check-in. Requests are subject to staff approval and resort policies.';
  const text = [
    EMAIL_BRAND.headerName,
    view.title,
    view.preview !== view.intro ? view.preview : undefined,
    view.status,
    view.intro,
    view.message,
    view.code ? `Your code: ${view.code}` : undefined,
    ...details.map((row) => `${row.label}: ${row.value}`),
    view.notice,
    cta ? `${cta.label}: ${cta.url}\n${ctaHint}` : undefined,
    ...(view.visitReminders
      ? [
          'Before your visit',
          balanceReminder,
          `${EMAIL_BRAND.address}${directionsUrl ? `\nGet directions: ${directionsUrl}` : ''}`,
          `Resort Policies & Guidelines${policiesUrl ? `\nView Terms & Conditions and resort guidelines: ${policiesUrl}` : ''}`,
          changesReminder,
        ]
      : []),
    `Need a hand? Contact our resort team at ${EMAIL_BRAND.supportEmail}.`,
    `With warm regards,\nThe ${EMAIL_BRAND.name} team`,
    'This is a transactional email about your resort booking or request.',
  ]
    .filter(Boolean)
    .join('\n\n');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${e(view.subject)}</title>
<style>body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}table{border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt}a:focus{outline:2px solid ${c.ocean};outline-offset:3px}@media screen and (max-width:620px){.outer{padding:12px 8px!important}.pad{padding:26px 22px!important}.heading{font-size:29px!important;line-height:36px!important}.detail-label{width:40%!important}.cta{display:block!important;text-align:center!important}}</style></head>
<body style="margin:0;padding:0;width:100%;background-color:${c.background};color:${c.ink};font-family:Arial,Helvetica,sans-serif;">
<div aria-hidden="true" style="display:none;font-size:1px;line-height:1px;color:${c.background};max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${e(view.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${c.background}"><tr><td class="outer" align="center" style="padding:32px 12px;">
<!--[if mso]><table role="presentation" width="600" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;table-layout:fixed;background-color:#ffffff;border:1px solid #e4e2d9;">
<tr><td height="5" bgcolor="${c.ocean}" style="height:5px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td class="pad" style="padding:30px 36px 26px;border-bottom:1px solid #ece8df;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;"><tr>
<td width="56" valign="middle" style="width:56px;"><img src="${e(EMAIL_BRAND.logoUrl)}" alt="${e(EMAIL_BRAND.headerName)} logo" width="56" height="56" style="display:block;width:56px;height:56px;border:0;outline:none;text-decoration:none;"></td>
<td width="16" style="width:16px;font-size:0;line-height:0;">&nbsp;</td>
<td valign="middle" style="overflow-wrap:anywhere;word-wrap:break-word;"><p style="margin:0;color:${c.ink};font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:30px;font-weight:normal;">${e(EMAIL_BRAND.headerName)}</p>
<p style="margin:7px 0 0;color:${c.muted};font-size:11px;line-height:18px;letter-spacing:2px;text-transform:uppercase;">Samal Island, Philippines</p></td>
</tr></table></td></tr>
<tr><td class="pad" style="padding:32px 36px;overflow-wrap:anywhere;word-wrap:break-word;">
<span style="display:inline-block;padding:6px 11px;border-radius:4px;background-color:${tone.background};color:${tone.color};font-size:12px;line-height:20px;font-weight:bold;">${e(view.status)}</span>
<h1 class="heading" style="margin:21px 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:34px;line-height:41px;font-weight:normal;overflow-wrap:anywhere;">${e(view.title)}</h1>
<p style="margin:0 0 22px;color:${c.muted};font-size:16px;line-height:26px;">${paragraph(view.intro)}</p>
${view.message ? `<p style="margin:0 0 24px;color:${c.ink};font-size:15px;line-height:25px;overflow-wrap:anywhere;word-break:break-word;">${paragraph(view.message)}</p>` : ''}
${view.code ? `<table role="presentation" width="100%"><tr><td align="center" style="padding:22px 8px;background-color:${c.background};border:1px solid ${c.sand};"><p style="margin:0 0 10px;font-size:12px;line-height:18px;color:${c.muted};">YOUR VERIFICATION CODE</p><p style="margin:0;font-family:'Courier New',monospace;font-size:36px;line-height:44px;letter-spacing:6px;color:${c.ink};">${e(view.code)}</p></td></tr></table>` : ''}
${details.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:0 0 24px;border-top:1px solid #ece8df;">${details.map((row) => `<tr><td class="detail-label" width="38%" valign="top" style="width:38%;padding:13px 12px 13px 0;border-bottom:1px solid #ece8df;font-size:13px;line-height:21px;color:${c.muted};overflow-wrap:anywhere;">${e(row.label)}</td><td valign="top" style="padding:13px 0;border-bottom:1px solid #ece8df;font-size:14px;line-height:21px;color:${c.ink};font-weight:bold;overflow-wrap:anywhere;word-break:break-word;">${e(row.value)}</td></tr>`).join('')}</table>` : ''}
${view.notice ? `<table role="presentation" width="100%" style="margin:22px 0 26px;"><tr><td style="padding:16px 18px;border-left:3px solid ${c.sand};background-color:${c.background};font-size:14px;line-height:23px;color:${c.ink};">${paragraph(view.notice)}</td></tr></table>` : ''}
${cta ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td align="left"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${c.ocean}" style="border-radius:5px;mso-padding-alt:14px 22px;"><a class="cta" href="${e(cta.url)}" style="display:inline-block;padding:14px 22px;min-height:20px;font-size:15px;line-height:22px;font-weight:bold;text-decoration:none;color:#ffffff;">${e(cta.label)}</a></td></tr></table><p style="margin:14px 0 0;color:${c.muted};font-size:12px;line-height:20px;">${e(ctaHint)}<br>If the button doesn't open, visit:<br><a href="${e(cta.url)}" style="color:${c.ocean};text-decoration:underline;overflow-wrap:anywhere;word-break:break-word;">${e(cta.url)}</a></p></td></tr></table>` : ''}
${
  view.visitReminders
    ? `<table role="presentation" width="100%" style="margin:28px 0 0;border-top:1px solid #ece8df;"><tr><td style="padding:20px 0 0;font-size:13px;line-height:22px;color:${c.muted};">
<h2 style="margin:0 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:${c.ink};">Before your visit</h2>
<p style="margin:0 0 12px;">${balanceReminder}</p>
<p style="margin:0 0 12px;">${e(EMAIL_BRAND.address)}${directionsUrl ? `<br><a href="${e(directionsUrl)}" style="color:${c.ocean};text-decoration:underline;">Get directions</a>` : ''}</p>
<p style="margin:0;"><strong style="color:${c.ink};">Resort Policies &amp; Guidelines</strong>${policiesUrl ? `<br><a href="${e(policiesUrl)}" style="color:${c.ocean};text-decoration:underline;">View Terms &amp; Conditions and resort guidelines</a>` : ''}</p>
</td></tr></table>`
    : ''
}<p style="margin:30px 0 0;font-size:14px;line-height:23px;color:${c.muted};">With warm regards,<br><strong style="color:${c.ink};">The Muni-Muni Resort team</strong></p>
</td></tr><tr><td class="pad" style="padding:24px 36px;background-color:#f4f3ee;border-top:1px solid #ece8df;overflow-wrap:anywhere;">
<p style="margin:0 0 6px;color:${c.ink};font-size:15px;line-height:23px;font-weight:bold;">Need a hand?</p>${view.visitReminders ? `<p style="margin:0 0 10px;color:${c.muted};font-size:13px;line-height:22px;">${changesReminder}</p>` : ''}<p style="margin:0;color:${c.muted};font-size:13px;line-height:22px;">Our resort team is here to help.<br><a href="mailto:${EMAIL_BRAND.supportEmail}" style="color:${c.ocean};text-decoration:underline;word-break:break-word;">${EMAIL_BRAND.supportEmail}</a></p></td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
<p style="margin:18px auto 0;max-width:560px;color:${c.muted};font-size:11px;line-height:18px;">Muni-Muni Resort<br>This is a transactional email about your resort booking or request.</p>
</td></tr></table></body></html>`;
  return { subject: view.subject, preview: view.preview, html, text };
}
