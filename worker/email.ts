// The notification the owner receives: HTML for Gmail, Outlook and phones, with a plain-text copy.
// Tables and inline styles only, because mail programs ignore most other CSS.
import type { ContactValues } from '../src/lib/contact.ts';

const SITE = 'https://krinakhunt.in';

export type Palette = { bg: string; card: string; accent: string; muted: string; text: string; line: string };
export type Enquiry = ContactValues & { topic: string; sentAt: Date };

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ENTITIES[c]);

export function contactEmail({ name, email, subject, message, topic, sentAt }: Enquiry, p: Palette) {
  const when = `${new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(sentAt)} IST`;
  // Encoded, so an address containing ? or & cannot add a recipient to the reply.
  const reply = escapeHtml(`mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(`Re: ${subject}`)}`);
  const font = 'font-family:Arial,Helvetica,sans-serif';

  const row = (label: string, value: string) => `
        <tr><td style="padding:14px 0 0;${font};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${p.muted}">${label}</td></tr>
        <tr><td style="padding:4px 0 0;${font};font-size:16px;line-height:1.5;color:${p.text};word-break:break-word">${escapeHtml(value)}</td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>New Contact Enquiry</title></head>
<body style="margin:0;padding:0;background:${p.bg}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${p.bg}"><tr><td align="center" style="padding:32px 12px">
    <!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${p.card}" style="max-width:560px;background:${p.card};border:1px solid ${p.line};border-top:4px solid ${p.accent}">
      <tr><td style="padding:28px 24px 0">
        <img src="${SITE}/apple-touch-icon.png" width="56" height="56" alt="Krina Khunt" style="display:block;border:0;border-radius:12px;color:${p.accent}">
        ${topic ? `<p style="margin:20px 0 0;${font};font-size:12px;letter-spacing:3px;text-transform:uppercase;color:${p.accent}">${escapeHtml(topic)}</p>` : ''}
        <h1 style="margin:${topic ? 6 : 20}px 0 0;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-weight:normal;font-size:30px;color:${p.text}">New Contact Enquiry</h1>
      </td></tr>
      <tr><td style="padding:8px 24px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${row('Full name', name)}${row('Email address', email)}${row('Subject', subject)}${row('Submitted', when)}
        </table>
      </td></tr>
      <tr><td style="padding:22px 24px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${p.bg}" style="padding:18px 20px;border-left:3px solid ${p.accent};background:${p.bg};${font};font-size:16px;line-height:1.6;color:${p.text};word-break:break-word">${escapeHtml(message).replace(/\n/g, '<br>')}</td></tr></table>
      </td></tr>
      <tr><td style="padding:24px">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${p.accent}" style="background:${p.accent}">
          <a href="${reply}" style="display:inline-block;padding:14px 26px;${font};font-size:13px;letter-spacing:2px;text-transform:uppercase;text-decoration:none;color:${p.bg}">Reply</a>
        </td></tr></table>
      </td></tr>
      <tr><td style="padding:18px 24px;border-top:1px solid ${p.line};${font};font-size:12px;line-height:1.6;color:${p.muted}">Sent from the contact form on <a href="${SITE}" style="color:${p.accent}">krinakhunt.in</a>. Replying to this email answers the visitor.</td></tr>
    </table>
    <!--[if mso]></td></tr></table><![endif]-->
  </td></tr></table>
</body>
</html>`;

  const plain = [
    'New Contact Enquiry',
    '',
    `Full name: ${name}`,
    `Email address: ${email}`,
    `Subject: ${subject}`,
    ...(topic ? [`Topic: ${topic}`] : []),
    `Submitted: ${when}`,
    '',
    'Message:',
    message,
    '',
    `-- \nSent from the contact form on ${SITE}. Reply to this email to answer the visitor.`,
  ].join('\n');

  return { subject: `[krinakhunt.in] ${subject}`, html, text: plain };
}
