// The invoice email: its default subject and message, the signature, and checks on what the form sends.
import { asRow, fail } from './quote';

/**
 * The name people see and the signature below every message. Changed in the email window and kept
 * for the next emails. The app adds the signature itself rather than using the Gmail one, because
 * that one changes with the address the mailbox sends from.
 */
export interface EmailLook {
  name: string; // the sender name people see, such as "Total Site Management Accounting"
  title: string; // the first line of the signature, in bold
  phone: string;
  website: string;
  email: string;
  logo: LogoChoice; // on the left of the signature
}

/** picture: the uploaded logo. text: "TSM" in letters, which spam filters like better. */
export type LogoChoice = 'picture' | 'text' | 'none';

export const LOOK: EmailLook = {
  name: 'Total Site Management Accounting',
  title: 'Accounting Team',
  phone: '(281) 301-5262',
  website: 'www.totalsitemanagement.com',
  email: '',
  logo: 'text', // spam filters take points off short emails with a picture, but not for letters
};

const line = (value: unknown, most: number, what: string) => {
  const clean = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (clean.length > most) fail(`The ${what} is too long.`);
  return clean;
};

export function cleanLook(value: unknown): EmailLook {
  const row = asRow(value);
  const look = {
    name: line(row.name, 80, 'name people see').replace(/["<>]/g, ''),
    title: line(row.title, 120, 'signature title'),
    phone: line(row.phone, 40, 'phone number'),
    website: line(row.website, 200, 'website'),
    email: line(row.email, 254, 'signature email'),
    logo: (row.logo === false || row.logo === 'none' ? 'none' : row.logo === 'text' ? 'text' : 'picture') as LogoChoice,
  };
  if (!look.name) fail('Type the name people see.');
  if (look.website && !/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(look.website)) fail('The website in the signature is not a web address.');
  if (look.email && !ADDRESS.test(look.email)) fail('The email in the signature is not an email address.');
  return look;
}

export interface Draft {
  to: string[];
  cc: string[];
  subject: string;
  message: string;
  excel: boolean; // also attach the Excel file
  look: EmailLook;
  keep: boolean; // use this name and signature for the next emails too
}

const ADDRESS = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const MOST_ADDRESSES = 20;

export function defaultSubject(number: string, workOrder: string): string {
  return workOrder.trim() ? `Invoice ${number} - Work Order ${workOrder.trim()}` : `Invoice ${number}`;
}

export function defaultMessage(number: string, workOrder: string): string {
  const work = workOrder.trim() ? `the work completed under Work Order ${workOrder.trim()}` : 'the work completed';
  return [
    'Greetings,',
    `Please find attached Invoice ${number} for ${work}.`,
    'Let me know if you need anything further from our side.',
    'Best regards,',
  ].join('\n\n');
}

/** Email addresses from a list, or from text with commas, semicolons or spaces between them. */
export function readAddresses(value: unknown): string[] {
  const parts = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const found = new Map<string, string>(); // the same address twice, in any capitals, is kept once
  for (const part of parts) {
    if (typeof part !== 'string') continue;
    for (const address of part.split(/[\s,;]+/)) {
      const clean = address.trim().replace(/^<|>$/g, '');
      if (clean && !found.has(clean.toLowerCase())) found.set(clean.toLowerCase(), clean);
    }
  }
  return [...found.values()];
}

function checkAddresses(list: string[], where: string): string[] {
  const wrong = list.find((address) => address.length > 254 || !ADDRESS.test(address));
  if (wrong) fail(`"${wrong}" in ${where} is not an email address.`);
  if (list.length > MOST_ADDRESSES) fail(`That is too many addresses. The most allowed is ${MOST_ADDRESSES}.`);
  return list;
}

export function cleanDraft(body: unknown): Draft {
  const row = asRow(body);
  const to = checkAddresses(readAddresses(row.to), 'Send to');
  const cc = checkAddresses(readAddresses(row.cc), 'CC')
    .filter((address) => !to.some((other) => other.toLowerCase() === address.toLowerCase()));
  if (!to.length) fail('Choose or type at least one address to send to.');
  const subject = typeof row.subject === 'string' ? row.subject.replace(/\s+/g, ' ').trim() : '';
  if (!subject) fail('Type a subject.');
  if (subject.length > 300) fail('The subject is too long.');
  const message = typeof row.message === 'string' ? row.message.replace(/\r\n?/g, '\n').trim() : '';
  if (!message) fail('Type a message.');
  if (message.length > 20_000) fail('The message is too long.');
  const look = row.look === undefined ? LOOK : cleanLook(row.look);
  return { to, cc, subject, message, excel: row.excel === true, look, keep: row.keep === true };
}

const escape = (text: string) => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const FONT = 'font-family:Arial,Helvetica,sans-serif;';

const link = (href: string, text: string) =>
  `<div><a href="${escape(href)}" style="color:#1155cc;font-size:16px">${escape(text)}</a></div>`;

/** The email as a web page, the way Gmail shows it. logo is the address of the logo picture, if there is one. */
export function emailHtml(message: string, look: EmailLook, logo: string | null): string {
  const paragraphs = message.split(/\n\s*\n/)
    .map((paragraph) => `<p style="margin:0 0 14px">${escape(paragraph.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
  const picture = look.logo === 'none' ? '' : look.logo === 'picture' && logo
    ? `<img src="${logo}" alt="TSM, Total Site Management LLC" width="120" style="display:block;width:120px;height:auto;border:0">`
    : `<div style="font-family:Georgia,'Times New Roman',serif;font-size:40px;font-weight:bold;line-height:1;color:#1b2333">TSM</div>
       <div style="font-family:Georgia,'Times New Roman',serif;font-size:9px;color:#1b2333;margin-top:4px">Total Site Management LLC</div>`;
  const digits = look.phone.replace(/\D/g, '');
  const lines = [
    look.title && `<div style="font-size:20px;font-weight:bold;color:#000;margin-bottom:10px">${escape(look.title)}</div>`,
    look.phone && (digits.length >= 7 ? link(`tel:${digits.length === 10 ? '+1' : '+'}${digits}`, look.phone) : `<div style="font-size:16px">${escape(look.phone)}</div>`),
    look.website && link(/^https?:\/\//i.test(look.website) ? look.website : `https://${look.website}`, look.website),
    look.email && link(`mailto:${look.email}`, look.email),
  ].filter(Boolean).join('\n      ');
  const signature = !picture && !lines ? '' : `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;${FONT}">
  <tr>
    ${picture ? `<td style="padding:0 28px 0 12px;vertical-align:middle">${picture}</td>` : ''}
    <td style="vertical-align:middle;line-height:1.5">
      ${lines}
    </td>
  </tr>
</table>`;
  return `<div style="${FONT}font-size:14px;line-height:1.5;color:#222">
${paragraphs}${signature}
</div>`;
}

/** The same email as plain text, for mail programs that don't show pictures and colors. */
export function emailText(message: string, look: EmailLook): string {
  const website = look.website && (/^https?:\/\//i.test(look.website) ? look.website : `https://${look.website}`);
  const signature = [look.title, look.phone, website, look.email].filter(Boolean).join('\n');
  return signature ? `${message}\n\n${signature}\n` : `${message}\n`;
}

/** Extra files: Gmail turns these away, so they are stopped before sending. */
const BLOCKED = /\.(ade|adp|apk|appx|bat|cab|chm|cmd|com|cpl|dll|dmg|exe|hta|ins|isp|iso|jar|js|jse|lib|lnk|mde|msc|msi|msix|msp|mst|nsh|pif|ps1|scr|sct|shb|sys|vb|vbe|vbs|vxd|wsc|wsf|wsh)$/i;
export const MOST_BYTES = 24 * 1024 * 1024; // Gmail takes 25 MB per email, a little of it for the text

/** A file name that is safe to send: no folders, no odd characters. */
export function cleanFileName(name: string): string {
  const clean = name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f"<>|:*?]/g, '').trim().slice(-150);
  return clean || 'file';
}

export function checkFiles(files: { name: string; size: number }[]) {
  const blocked = files.find((file) => BLOCKED.test(file.name));
  if (blocked) fail(`Gmail doesn't allow files like ${blocked.name}. Put it in a .zip or leave it out.`);
  if (files.length > 20) fail('That is too many files. The most is 20 in one email.');
}

export const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
