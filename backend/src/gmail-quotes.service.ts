import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import MailComposer from 'nodemailer/lib/mail-composer';
import type { Attachment } from 'nodemailer/lib/mailer';
import { ClientsService } from './clients.service';
import { CompanyService } from './company.service';
import { DatabaseService } from './database.service';
import { createHash } from 'node:crypto';
import { draftText, hasNote, noteHtml, withoutNote } from './mail-reading';
import { pdfText } from './pdf-text';
import { QuotesService } from './quotes.service';
import { parseDetails } from './reading/parseDetails';
import { parseJob } from './reading/parseJob';
import { StoresService } from './stores.service';

const CHECK_EVERY = 60_000;
const QUIET = 2 * 60_000; // a draft is finished when it hasn't changed for this long
const BIGGEST_PDF = 15 * 1024 * 1024;

/** What the app needs from one Gmail conversation. */
export interface Thread {
  id: string;
  subject: string;
  senders: string[]; // "Nicole@siteworksconsulting.com <emailer@facilit.fm>", the people who wrote in it
  pdfs: { name: string; content: Buffer }[]; // newest first
  draft: Buffer | null; // the reply draft, as Gmail keeps it
}

export interface Outcome {
  quoteId: number | null;
  problems: string[];
  draft: Buffer | null; // the draft with the quotation PDF (or a note) to put in place of the old one
  summary: string;
}

/** The Gmail account that is read, which can be another one than the one sending invoices. */
export function readerSettings() {
  const user = process.env.QUOTES_MAIL_USER?.trim() ?? '';
  const password = (process.env.QUOTES_MAIL_PASSWORD ?? '').replace(/\s+/g, ''); // Google shows app passwords in groups of four
  return user && password ? { user, password } : null;
}

/** Signs in to Gmail for reading. Throws a readable message when Google says no. */
export async function openGmail(settings: { user: string; password: string }) {
  const client = new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true, logger: false,
    auth: { user: settings.user, pass: settings.password },
  });
  try {
    await client.connect();
  } catch (error) {
    throw new Error((error as { authenticationFailed?: boolean }).authenticationFailed
      ? `Google refused the sign-in for ${settings.user}. Check the app password, and that IMAP is on in that Gmail.`
      : `Couldn't reach Gmail: ${(error as Error).message}`);
  }
  return client;
}

/** A draft with a breakdown and a total: the app makes its quotation. Other drafts are left alone. */
export function looksLikeProposal(text: string): boolean {
  const job = parseJob(text);
  return job.parts.some((part) => part.items.length > 0) && /^\W*(?:grand\s+)?total\b[^\n]*\d/im.test(text);
}

/** What the draft said when the app last made its quotation, to make it again only after a change. */
const fingerprint = (text: string, noted: boolean) => createHash('sha256').update(`${noted ? 'note\n' : ''}${text}`).digest('hex');

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: process.env.TIME_ZONE || 'America/Chicago' });

@Injectable()
export class GmailQuotesService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Gmail quotes');
  private timer: NodeJS.Timeout | null = null;
  private first: NodeJS.Timeout | null = null;
  private running = false;
  private readonly skipped = new Set<string>(); // drafts already looked at, by Gmail id: a changed draft gets a new id
  last: { at: string; problem: string | null } | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly quotes: QuotesService,
    private readonly clients: ClientsService,
    private readonly stores: StoresService,
    private readonly company: CompanyService,
  ) {}

  /** On once the Gmail account to read is set up, unless GMAIL_QUOTES=off. */
  enabled() {
    return Boolean(readerSettings()) && process.env.GMAIL_QUOTES !== 'off';
  }

  account() {
    return readerSettings()?.user ?? null;
  }

  onApplicationBootstrap() {
    if (!this.enabled()) return;
    this.timer = setInterval(() => void this.check(), CHECK_EVERY);
    this.first = setTimeout(() => void this.check(), 15_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.first) clearTimeout(this.first);
  }

  /** What the last checks did, newest first. */
  async recent() {
    return this.db.query<{ subject: string; quote_id: number | null; problem: string | null; at: string; kind: string | null; work_order: string | null }>(
      `SELECT g.subject, g.quote_id, g.problem, to_char(g.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
              q.data->>'kind' AS kind, q.work_order
       FROM gmail_quotes g LEFT JOIN quotes q ON q.id = g.quote_id ORDER BY g.updated_at DESC LIMIT 15`);
  }

  /**
   * Looks once at the drafts. A reply draft with a breakdown and a total, unchanged for 2 minutes (or right
   * away when asked from the app), gets its quotation PDF. Several calls at once run only one check.
   */
  async check(now = false): Promise<{ done: number; problem: string | null }> {
    const settings = readerSettings();
    if (!settings) return { done: 0, problem: "The Gmail account to read isn't set up yet." };
    if (this.running) return { done: 0, problem: null };
    this.running = true;
    let client: ImapFlow | null = null;
    let done = 0;
    try {
      const since = await this.since(settings.user);
      client = await openGmail(settings);
      const folders = await client.list();
      const all = folders.find((f) => f.specialUse === '\\All')?.path ?? '[Gmail]/All Mail';
      const drafts = folders.find((f) => f.specialUse === '\\Drafts')?.path ?? '[Gmail]/Drafts';

      // The reply drafts saved since this account was set up, and not changed in the last 2 minutes
      let lock = await client.getMailboxLock(drafts);
      const waiting: { uid: number; emailId: string; threadId: string; subject: string }[] = [];
      try {
        const listed = client.mailbox && client.mailbox.exists
          ? await client.fetchAll('1:*', { uid: true, emailId: true, threadId: true, internalDate: true, envelope: true }, { uid: false })
          : [];
        for (const one of listed) {
          const saved = new Date(one.internalDate ?? 0).getTime();
          if (!one.emailId || !one.threadId || !one.envelope?.inReplyTo) continue; // only replies
          if (saved < since.getTime() || (!now && Date.now() - saved < QUIET)) continue;
          if (this.skipped.has(one.emailId)) continue;
          waiting.push({ uid: one.uid, emailId: one.emailId, threadId: one.threadId, subject: one.envelope?.subject ?? '' });
        }
      } finally {
        lock.release();
      }

      for (const one of waiting) {
        const subject = one.subject.replace(/^(?:\s*(?:re|fwd?|fw)\s*:\s*)+/i, '');
        try {
          lock = await client.getMailboxLock(drafts);
          let source: Buffer | null = null;
          try {
            const full = await client.fetchOne(String(one.uid), { source: true }, { uid: true });
            source = full && full.source ? full.source : null;
          } finally {
            lock.release();
          }
          if (!source) continue;

          // Only drafts with a proposal in them, and only when it changed since last time
          const mail = await simpleParser(source);
          const html = typeof mail.html === 'string' ? mail.html : null;
          const text = draftText(html, mail.text);
          if (!looksLikeProposal(text)) {
            this.skipped.add(one.emailId);
            continue;
          }
          const [before] = await this.db.query<{ fingerprint: string | null }>(
            'SELECT fingerprint FROM gmail_quotes WHERE thread_id = $1', [one.threadId]);
          if (before?.fingerprint === fingerprint(text, hasNote(html))) {
            this.skipped.add(one.emailId);
            continue;
          }

          lock = await client.getMailboxLock(all);
          let thread: Thread & { draftId: string | null };
          try {
            thread = await this.readThread(client, one.threadId, { id: one.emailId, source });
          } finally {
            lock.release();
          }
          const outcome = await this.handle(thread);

          // The new draft goes in before the old one is removed, so the proposal is never lost
          if (outcome.draft) {
            await client.append(drafts, outcome.draft, ['\\Draft', '\\Seen']);
            lock = await client.getMailboxLock(drafts);
            try {
              const old = await client.search({ emailId: one.emailId }, { uid: true });
              if (old && old.length) await client.messageDelete(old, { uid: true });
            } finally {
              lock.release();
            }
          }
          this.skipped.add(one.emailId);
          await this.remember(one.threadId, thread.subject || subject, outcome, fingerprint(text, outcome.problems.length > 0));
          this.log.log(`${thread.subject || subject}: ${outcome.summary}`);
          done += 1;
        } catch (error) {
          const problem = `Couldn't finish this draft: ${(error as Error).message}`;
          this.log.error(`${subject || one.threadId}: ${problem}`);
          this.skipped.add(one.emailId); // tried again once the draft changes
          await this.remember(one.threadId, subject, { quoteId: null, problems: [problem], draft: null, summary: problem }, null);
        }
      }
      this.last = { at: new Date().toISOString(), problem: null };
      return { done, problem: null };
    } catch (error) {
      const message = (error as Error).message;
      const problem = /^(Google refused|Couldn't reach)/.test(message) ? message : `Couldn't check Gmail: ${message}`;
      if (this.last?.problem !== problem) this.log.warn(problem);
      this.last = { at: new Date().toISOString(), problem };
      return { done, problem };
    } finally {
      this.running = false;
      await client?.logout().catch(() => undefined);
    }
  }

  /** Drafts saved before the account was set up are left alone, so old drafts don't all get a PDF at once. */
  private async since(account: string): Promise<Date> {
    await this.db.query('INSERT INTO gmail_accounts (account) VALUES ($1) ON CONFLICT (account) DO NOTHING', [account.toLowerCase()]);
    const [row] = await this.db.query<{ since: Date }>('SELECT since FROM gmail_accounts WHERE account = $1', [account.toLowerCase()]);
    return new Date(row.since);
  }

  /** The newest draft of a conversation, with the Drafts folder open. */
  private async newestDraft(client: ImapFlow, threadId: string): Promise<{ id: string; source: Buffer } | null> {
    const uids = await client.search({ threadId }, { uid: true }) || [];
    if (!uids.length) return null;
    const found = await client.fetchAll(uids, { uid: true, emailId: true, internalDate: true }, { uid: true });
    found.sort((a, b) => new Date(b.internalDate ?? 0).getTime() - new Date(a.internalDate ?? 0).getTime());
    const newest = found[0];
    if (!newest?.emailId) return null;
    const full = await client.fetchOne(String(newest.uid), { source: true }, { uid: true });
    return full && full.source ? { id: newest.emailId, source: full.source } : null;
  }

  private async readThread(client: ImapFlow, threadId: string, fromDrafts: { id: string; source: Buffer } | null = null): Promise<Thread & { draftId: string | null }> {
    const uids = await client.search({ threadId }, { uid: true }) || [];
    const messages = uids.length
      ? await client.fetchAll(uids, { uid: true, flags: true, labels: true, emailId: true, envelope: true, bodyStructure: true, internalDate: true }, { uid: true })
      : [];
    messages.sort((a, b) => new Date(b.internalDate ?? 0).getTime() - new Date(a.internalDate ?? 0).getTime());
    const isDraft = (m: (typeof messages)[number]) =>
      m.flags?.has('\\Draft') || m.labels?.has('\\Draft') || (fromDrafts !== null && m.emailId === fromDrafts.id);
    const draft = fromDrafts ? null : messages.find(isDraft);
    const others = messages.filter((m) => !isDraft(m));
    const first = others[others.length - 1] ?? draft;

    const senders = others.flatMap((m) => (m.envelope?.from ?? []).map((a) => `${a.name ?? ''} <${a.address ?? ''}>`));
    const pdfs: Thread['pdfs'] = [];
    for (const message of others) {
      for (const part of pdfParts(message.bodyStructure)) {
        if (pdfs.length >= 3 || (part.size ?? 0) > BIGGEST_PDF) continue;
        const download = await client.download(String(message.uid), part.part, { uid: true });
        if (!('content' in download) || !download.content) continue;
        pdfs.push({ name: part.name, content: await streamed(download.content) });
      }
    }
    let raw: Buffer | null = fromDrafts?.source ?? null;
    if (!raw && draft) {
      const full = await client.fetchOne(String(draft.uid), { source: true }, { uid: true });
      raw = full && full.source ? full.source : null;
    }
    return {
      id: threadId,
      subject: (first?.envelope?.subject ?? '').replace(/^(?:\s*(?:re|fwd?|fw)\s*:\s*)+/i, ''),
      senders,
      pdfs,
      draft: raw,
      draftId: fromDrafts?.id ?? draft?.emailId ?? null,
    };
  }

  /** Makes or updates the quotation of a conversation, and the draft that carries its PDF or a note. */
  async handle(thread: Thread): Promise<Outcome> {
    if (!thread.draft) {
      return { quoteId: null, problems: ['There is no reply draft in this conversation.'], draft: null, summary: 'no draft' };
    }
    const mail = await simpleParser(thread.draft);
    const proposal = draftText(typeof mail.html === 'string' ? mail.html : null, mail.text);
    const job = parseJob(proposal);
    const company = await this.company.get();

    // The work order PDF, the subject and who wrote say the work order, the client and the store
    const texts: string[] = [];
    for (const pdf of thread.pdfs) {
      try {
        texts.push(await pdfText(pdf.content, company.name));
      } catch {
        // A broken or locked PDF: the subject may still say enough
      }
    }
    const clients = await this.clients.list();
    const stores = (await this.stores.list()) as unknown as { name: string; number: string; address: string; client_ids: number[] }[];
    const details = parseDetails([thread.subject, '', ...texts, '', ...thread.senders.map((s) => `From: ${s}`)].join('\n'), clients, stores);

    const problems: string[] = [];
    const items = job.parts.flatMap((part) => part.items);
    if (!items.length) problems.push('No breakdown was found in the draft (lines such as "Tech 1 Repair: 4 hrs x $85 = $340").');
    problems.push(...job.problems);
    if (!details.work_order) problems.push('No work order number was found in the subject or the work order PDF.');
    if (!details.client_id) {
      problems.push('The client was not recognized. Add the name or the email domain under Other names or Email domains of the client in the app.');
    }
    if (!details.store_name || !details.store_address) {
      problems.push(thread.pdfs.length
        ? 'The store name or address was not found in the work order PDF.'
        : 'There is no work order PDF in this conversation, so the store name and address were not found.');
    }
    if (problems.length) {
      return { quoteId: null, problems, draft: await rebuild(mail, { note: noteHtml(problems) }), summary: problems.join(' ') };
    }

    // The same conversation again (after fixing something) updates its quotation instead of making another
    const [before] = await this.db.query<{ quote_id: number | null }>(
      'SELECT g.quote_id FROM gmail_quotes g JOIN quotes q ON q.id = g.quote_id WHERE g.thread_id = $1', [thread.id]);
    const saved = await this.quotes.save(before?.quote_id ?? null, {
      client_id: details.client_id,
      kind: job.kind ?? 'quotation',
      subject: '',
      work_order: details.work_order,
      date: today(),
      store_name: details.store_name,
      store_address: details.store_address,
      currency: company.currency,
      tax_name: company.tax_name,
      tax_rate: company.tax_rate,
      parts: job.parts,
      options: job.options,
    });
    let pdf: { file: Uint8Array | Buffer; name: string };
    try {
      pdf = await this.quotes.pdf(saved.id);
    } catch (error) {
      const problem = `The quotation was saved, but its PDF couldn't be made: ${(error as Error).message}`;
      return { quoteId: saved.id, problems: [problem], draft: await rebuild(mail, { note: noteHtml([problem]) }), summary: problem };
    }
    return {
      quoteId: saved.id,
      problems: [],
      draft: await rebuild(mail, { pdf: { name: pdf.name, content: Buffer.from(pdf.file) } }),
      summary: `${job.kind === 'increase' ? 'Increase' : 'Quotation'} ${details.work_order} made and attached.`,
    };
  }

  private async remember(threadId: string, subject: string, outcome: Outcome, print: string | null) {
    await this.db.query(
      `INSERT INTO gmail_quotes (thread_id, subject, quote_id, problem, fingerprint) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (thread_id) DO UPDATE SET subject = $2, quote_id = COALESCE($3, gmail_quotes.quote_id), problem = $4,
         fingerprint = $5, updated_at = now()`,
      [threadId, subject.slice(0, 300), outcome.quoteId, outcome.problems.length ? outcome.problems.join(' ').slice(0, 1000) : null, print]);
  }
}

/** The PDF attachments in a message's structure, such as VendorPO-149673-02.pdf. */
function pdfParts(node: unknown): { part: string; name: string; size?: number }[] {
  const found: { part: string; name: string; size?: number }[] = [];
  const walk = (one: Record<string, unknown> | undefined) => {
    if (!one) return;
    const params = { ...(one.parameters as Record<string, string> | undefined), ...(one.dispositionParameters as Record<string, string> | undefined) };
    const name = params.filename ?? params.name ?? '';
    if ((one.type === 'application/pdf' || /\.pdf$/i.test(name)) && one.part) {
      found.push({ part: one.part as string, name: name || 'work-order.pdf', size: one.size as number | undefined });
    }
    for (const child of (one.childNodes as Record<string, unknown>[] | undefined) ?? []) walk(child);
  };
  walk(node as Record<string, unknown> | undefined);
  return found;
}

async function streamed(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  return Buffer.concat(chunks);
}

type Parsed = Awaited<ReturnType<typeof simpleParser>>;
const addresses = (value: Parsed['to']) => (Array.isArray(value) ? value : value ? [value] : []).map((v) => v.text).filter(Boolean).join(', ') || undefined;

/**
 * The same draft again, with the quotation PDF attached (in place of an earlier one) or with a note at
 * the top. Everything else stays: who it goes to, the subject, the text, the quoted emails and the
 * other attachments, and the reply headers that keep it in the conversation.
 */
export async function rebuild(mail: Parsed, change: { pdf?: { name: string; content: Buffer }; note?: string }): Promise<Buffer> {
  const html = withoutNote(typeof mail.html === 'string' ? mail.html : `<div>${(mail.text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</div>`);
  const isQuotation = (name = '') => /^(?:Quotation|Increase)-.*\.pdf$/i.test(name);
  const attachments: Attachment[] = mail.attachments
    .filter((a) => !(change.pdf && (a.filename === change.pdf.name || isQuotation(a.filename))))
    .map((a) => ({
      filename: a.filename, content: a.content, contentType: a.contentType,
      cid: a.contentId?.replace(/^<|>$/g, ''), contentDisposition: a.contentDisposition === 'inline' ? 'inline' : 'attachment',
    }));
  if (change.pdf) attachments.push({ filename: change.pdf.name, content: change.pdf.content, contentType: 'application/pdf' });
  const references = Array.isArray(mail.references) ? mail.references.join(' ') : mail.references;
  const text = (mail.text ?? '').replace(/^.*TSM Quotes:.*add the label Make quote again\.\s*/s, '');
  const composer = new MailComposer({
    from: addresses(mail.from),
    to: addresses(mail.to),
    cc: addresses(mail.cc),
    bcc: addresses(mail.bcc),
    subject: mail.subject,
    inReplyTo: mail.inReplyTo,
    references,
    html: change.note ? change.note + html : html,
    text: change.note ? `TSM Quotes: the quotation was not made. See the note in the draft.\n\n${text}` : text,
    attachments,
  });
  return composer.compile().build();
}
