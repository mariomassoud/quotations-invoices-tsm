import { HttpException, Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';
import { ClientsService } from './clients.service';
import { CompanyService } from './company.service';
import { DatabaseService } from './database.service';
import { InvoicesService } from './invoices.service';
import {
  EmailLook, LOOK, MOST_BYTES, checkFiles, cleanDraft, cleanLook, cleanFileName, defaultMessage, defaultSubject, emailHtml, emailText,
  megabytes, readAddresses,
} from './mail';
import { readPng } from './company.service';
import { asRow, fail } from './quote';

/** A file sent with the form, as the upload part of the back end hands it over. */
export interface Upload {
  originalname: string;
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/** Sends one email. Replaced in the automatic checks, so they never send anything. */
export type Sender = (mail: SendMailOptions) => Promise<unknown>;

export const NOT_SET_UP = "Email isn't set up yet. On the server run: bash live.sh email. On your laptop run: npm run email.";

/** The Gmail sign-in from the settings (.env), or null when email isn't set up. */
export function mailSettings() {
  const user = process.env.MAIL_USER?.trim() ?? '';
  const password = (process.env.MAIL_PASSWORD ?? '').replace(/\s+/g, ''); // Google shows app passwords in groups of four
  if (!user || !password) return null;
  return {
    user,
    password,
    from: process.env.MAIL_FROM?.trim() || user,
    host: process.env.MAIL_HOST?.trim() || 'smtp.gmail.com',
  };
}

export function gmailSender(settings: NonNullable<ReturnType<typeof mailSettings>>): Sender & { verify: () => Promise<unknown> } {
  const transport = createTransport({
    host: settings.host, port: 465, secure: true,
    auth: { user: settings.user, pass: settings.password },
    connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 60_000,
  });
  return Object.assign((mail: SendMailOptions) => transport.sendMail(mail), { verify: () => transport.verify() });
}

/** Gmail's reasons, in words that say what to do. */
export function mailProblem(error: unknown): string {
  const { code, responseCode, message } = error as { code?: string; responseCode?: number; message?: string };
  if (code === 'EAUTH' || responseCode === 535 || responseCode === 534) {
    return 'Google refused the email sign-in. Make a new app password and enter it again (bash live.sh email on the server, npm run email on your laptop).';
  }
  if (code === 'EENVELOPE' || responseCode === 553 || responseCode === 550) {
    return `Gmail refused one of the addresses. Check them and try again. (${message ?? 'no details'})`;
  }
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED'].includes(code ?? '')) {
    return "Couldn't reach Gmail. Check the internet connection and try again in a minute.";
  }
  if (responseCode === 421 || responseCode === 454) {
    return 'Gmail is not taking emails from this app right now. Try again later.';
  }
  return `The email was not sent. Gmail said: ${message ?? 'nothing'}`;
}

interface Sent {
  at: string;
  by: string;
  to: string[];
  cc: string[];
  files: string[];
}

@Injectable()
export class EmailService {
  private sender: Sender | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly invoices: InvoicesService,
    private readonly clients: ClientsService,
    private readonly company: CompanyService,
  ) {}

  /** For the automatic checks: sends through this instead of Gmail. */
  useSender(sender: Sender) {
    this.sender = sender;
  }

  private send(mail: SendMailOptions) {
    if (this.sender) return this.sender(mail);
    const settings = mailSettings();
    if (!settings) fail(NOT_SET_UP);
    return gmailSender(settings)(mail);
  }

  /** The address invoices are sent from, or null when email isn't set up. */
  private from(): string | null {
    if (this.sender) return 'accounting@totalsitemanagement.com';
    return mailSettings()?.from ?? null;
  }

  /** The sender name and signature, as last chosen. */
  async look(): Promise<EmailLook> {
    const [row] = await this.db.query<{ look: Partial<EmailLook> & { logo?: unknown } }>('SELECT look FROM email_settings');
    const named = process.env.MAIL_NAME?.trim();
    const saved = { ...row?.look };
    if (typeof saved.logo === 'boolean') saved.logo = saved.logo ? 'picture' : 'none'; // saved before there were three choices
    return { ...LOOK, ...(named ? { name: named } : {}), ...saved } as EmailLook;
  }

  /** The standard name and signature, set on Company details. */
  async saveLook(body: unknown) {
    const look = cleanLook(body);
    await this.db.query('UPDATE email_settings SET look = $1', [JSON.stringify(look)]);
    return this.lookAndLogo();
  }

  /** For Company details: the standard name and signature, and which logo picture there is. */
  async lookAndLogo() {
    const own = (await this.logo())?.own === true;
    return { look: await this.look(), logo: own ? 'own' : (await this.company.logo()) ? 'company' : null };
  }

  /** The logo uploaded for emails, or else the company logo, or null. */
  async logo(): Promise<{ image: Buffer; own: boolean } | null> {
    const [row] = await this.db.query<{ logo: Buffer | null }>('SELECT logo FROM email_settings');
    if (row?.logo) return { image: row.logo, own: true };
    const company = await this.company.logo();
    return company ? { image: company, own: false } : null;
  }

  async saveLogo(body: unknown) {
    await this.db.query('UPDATE email_settings SET logo = $1', [await readPng(body)]);
  }

  async removeLogo() {
    await this.db.query('UPDATE email_settings SET logo = NULL');
  }

  /**
   * Takes an address off the list offered for this invoice's client: the addresses used before,
   * and the client details too, so it isn't offered again.
   */
  async forget(id: number, body: unknown) {
    const [email] = readAddresses(asRow(body).email);
    if (!email) fail('Choose the address to remove.');
    const { client_id: clientId } = await this.invoices.get(id);
    if (clientId === null) return { removed: email };
    await this.db.transaction(async (query) => {
      await query('DELETE FROM client_emails WHERE client_id = $1 AND lower(email) = lower($2)', [clientId, email]);
      const [client] = await query<{ email: string }>('SELECT email FROM clients WHERE id = $1 FOR UPDATE', [clientId]);
      const kept = readAddresses(client?.email ?? '').filter((address) => address.toLowerCase() !== email.toLowerCase());
      if (client && kept.length !== readAddresses(client.email).length) {
        await query('UPDATE clients SET email = $1 WHERE id = $2', [kept.join(', '), clientId]);
      }
    });
    return { removed: email };
  }

  /** What the email window starts with: the addresses to choose from, the subject and the message. */
  async draft(id: number) {
    const { client_id: clientId, data, missing } = await this.invoices.get(id);
    const client = clientId === null ? null : await this.clients.find(clientId);
    const from = this.from();

    const saved = client ? readAddresses(client.email) : [];
    const used = clientId === null ? [] : await this.db.query<{ email: string }>(
      'SELECT email FROM client_emails WHERE client_id = $1 ORDER BY used_at DESC, email', [clientId]);
    const addresses: { email: string; note: string }[] = [];
    const add = (email: string, note: string) => {
      if (!addresses.some((a) => a.email.toLowerCase() === email.toLowerCase())) addresses.push({ email, note });
    };
    for (const email of saved) add(email, 'From the client details');
    for (const { email } of used) add(email, 'Used before');

    // Starts with the addresses of the last email to this client, or else the client's own address
    const [last] = clientId === null ? [] : await this.db.query<{ recipients: string[]; cc: string[] }>(
      `SELECT e.recipients, e.cc FROM invoice_emails e JOIN invoices i ON i.id = e.invoice_id
       WHERE i.client_id = $1 ORDER BY e.sent_at DESC LIMIT 1`, [clientId]);

    return {
      ready: from !== null,
      setup: from === null ? NOT_SET_UP : null,
      from: from ?? '',
      look: await this.look(),
      logo: (await this.logo())?.own === true ? 'own' : (await this.company.logo()) ? 'company' : null,
      problem: missing ?? (client ? null : 'Choose a client.'),
      file: `${data.number.replace(/ /g, '-')}.pdf`,
      addresses,
      to: last?.recipients ?? saved,
      cc: last?.cc ?? [],
      subject: defaultSubject(data.number, data.work_order),
      message: defaultMessage(data.number, data.work_order),
      sent: await this.history(id),
    };
  }

  /** When this invoice was emailed, newest first. */
  async history(id: number): Promise<Sent[]> {
    return this.db.query<Sent>(
      `SELECT to_char(sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, sent_by AS by, recipients AS to, cc, files
       FROM invoice_emails WHERE invoice_id = $1 ORDER BY sent_at DESC`, [id]);
  }

  /**
   * body is the form: its "data" part holds the addresses, subject, message and signature,
   * and files are the extra files chosen, such as completion pictures.
   */
  async sendInvoice(id: number, body: unknown, files: Upload[], by: string) {
    const { data } = asRow(body ?? {});
    let fields: unknown = body;
    if (typeof data === 'string') {
      try { fields = JSON.parse(data); } catch { fail('The form sent something unexpected. Reload the page and try again.'); }
    }
    const draft = cleanDraft(fields);
    if (asRow(fields).look === undefined) draft.look = await this.look();
    const from = this.from();
    if (!from) fail(NOT_SET_UP);
    // Browsers send file names as UTF-8, the upload part reads them as Latin-1
    const extra = files.map((file) => ({
      name: cleanFileName(Buffer.from(file.originalname, 'latin1').toString('utf8')),
      content: file.buffer, type: file.mimetype || 'application/octet-stream', size: file.size,
    }));
    checkFiles(extra);
    const { client_id: clientId } = await this.invoices.get(id);
    const pdf = await this.invoices.file(id, 'pdf'); // stops here if the invoice isn't complete
    const attachments: SendMailOptions['attachments'] = [
      { filename: pdf.name, content: pdf.file, contentType: 'application/pdf' },
    ];
    if (draft.excel) {
      const xlsx = await this.invoices.file(id, 'xlsx');
      attachments.push({
        filename: xlsx.name, content: xlsx.file,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    }
    for (const file of extra) attachments.push({ filename: file.name, content: file.content, contentType: file.type });
    const logo = draft.look.logo === 'picture' ? (await this.logo())?.image ?? null : null;
    if (logo) attachments.push({ filename: 'tsm-logo.png', content: logo, contentType: 'image/png', cid: 'tsm-logo' });
    const bytes = attachments.reduce((sum, file) => sum + (file.content as Buffer).length, 0);
    if (bytes * 4 / 3 > MOST_BYTES) { // attachments grow by a third on the way
      fail(`The files are ${megabytes(bytes)} together, and Gmail takes about ${megabytes(MOST_BYTES * 3 / 4)} of files per email. Leave some out or make the pictures smaller.`);
    }

    try {
      await this.send({
        from: { name: draft.look.name, address: from }, replyTo: from,
        to: draft.to, cc: draft.cc.length ? draft.cc : undefined,
        subject: draft.subject,
        text: emailText(draft.message, draft.look),
        html: emailHtml(draft.message, draft.look, logo ? 'cid:tsm-logo' : null),
        attachments,
      });
    } catch (error) {
      if (error instanceof HttpException) throw error; // already in plain words
      new Logger('Email').warn(`Invoice ${id} was not sent: ${(error as Error).message}`);
      fail(mailProblem(error));
    }

    // Sent. Writing it down can't undo that, so a problem here is only logged.
    try {
      await this.db.transaction(async (query) => {
        await query('INSERT INTO invoice_emails (invoice_id, sent_by, recipients, cc, subject, files) VALUES ($1, $2, $3, $4, $5, $6)',
          [id, by, draft.to, draft.cc, draft.subject, extra.map((file) => file.name)]);
        if (draft.keep) await query('UPDATE email_settings SET look = $1', [JSON.stringify(draft.look)]);
        if (clientId !== null) {
          for (const email of [...draft.to, ...draft.cc]) {
            await query(
              `INSERT INTO client_emails (client_id, email) VALUES ($1, $2)
               ON CONFLICT (client_id, lower(email)) DO UPDATE SET used_at = now()`, [clientId, email]);
          }
        }
      });
    } catch (error) {
      new Logger('Email').error(`Invoice ${id} was sent, but not written down: ${(error as Error).message}`);
    }
    return { to: draft.to, cc: draft.cc, sent: await this.history(id) };
  }
}
