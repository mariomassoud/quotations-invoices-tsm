import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { asRow, asRows, fail } from './quote';
import { ImportResult, StoresService } from './stores.service';

const CHECK_EVERY = 60_000; // how often to look whether an update is due
const RETRY_AFTER = 10 * 60_000; // after a problem such as no internet

class SignInRefused extends Error {}

export interface SyncStatus {
  configured: boolean;
  minutes: number;
  finished_at: string | null;
  problem: string | null;
}

/** Copies stores and clients from the Total Site Management system on a schedule. */
@Injectable()
export class SyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Sync');
  private timer?: NodeJS.Timeout;
  private cookies = ''; // the signed-in session, kept in memory only
  private running: Promise<ImportResult> | null = null;
  private problem: string | null = null;
  private refused = false; // sign-in was turned down, so wait for a person
  private waitUntil = 0;

  constructor(private readonly db: DatabaseService, private readonly stores: StoresService) {}

  private get settings() {
    return {
      url: (process.env.TSM_API_URL ?? '').trim().replace(/\/+$/, ''),
      email: (process.env.TSM_EMAIL ?? '').trim(),
      password: process.env.TSM_PASSWORD ?? '',
      minutes: Math.max(5, Number(process.env.TSM_SYNC_MINUTES) || 60),
    };
  }

  private get configured() {
    const { url, email, password } = this.settings;
    return Boolean(url && email && password);
  }

  onApplicationBootstrap() {
    if (!this.configured) return;
    this.timer = setInterval(() => void this.runIfDue(), CHECK_EVERY);
    void this.runIfDue();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async lastFinished(): Promise<Date | null> {
    const [row] = await this.db.query<{ finished_at: string }>(
      'SELECT extract(epoch FROM finished_at)::text AS finished_at FROM sync_state');
    return row ? new Date(Number(row.finished_at) * 1000) : null;
  }

  async status(): Promise<SyncStatus> {
    return {
      configured: this.configured,
      minutes: this.settings.minutes,
      finished_at: (await this.lastFinished())?.toISOString() ?? null,
      problem: this.problem,
    };
  }

  private async runIfDue() {
    try {
      if (this.running || this.refused || Date.now() < this.waitUntil) return;
      const last = await this.lastFinished();
      if (last && Date.now() - last.getTime() < this.settings.minutes * 60_000) return;
      await this.run();
    } catch (error) {
      this.logger.warn(`Update didn't finish: ${(error as Error).message}`);
    }
  }

  /** Updates now. If an update is already going, waits for that one. */
  async run(): Promise<ImportResult> {
    if (!this.configured) fail('Automatic updates are not set up yet. See the README.');
    this.running ??= this.update().finally(() => { this.running = null; });
    return this.running;
  }

  private async update(): Promise<ImportResult> {
    try {
      const clients = await this.list('clients');
      const stores = await this.list('stores');
      const result = await this.stores.importFromTsm([...clients, ...stores]);
      await this.db.query(
        `INSERT INTO sync_state (id, finished_at) VALUES (1, now())
         ON CONFLICT (id) DO UPDATE SET finished_at = excluded.finished_at`);
      this.problem = null;
      this.refused = false;
      this.logger.log(`Stores: ${result.storesAdded} added, ${result.storesUpdated} updated. New clients: ${result.clientsAdded}.`);
      return result;
    } catch (error) {
      this.refused = error instanceof SignInRefused;
      this.waitUntil = Date.now() + RETRY_AFTER;
      this.problem = (error as Error).message;
      fail(this.problem);
    }
  }

  private async send(path: string, options: RequestInit = {}): Promise<Response> {
    const { url } = this.settings;
    const { protocol, hostname } = new URL(url);
    // The password is sent to this address, so it has to be encrypted on the way.
    if (protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(hostname)) {
      throw new SignInRefused('TSM_API_URL has to start with https://');
    }
    try {
      return await fetch(`${url}${path}`, { ...options, redirect: 'error', signal: AbortSignal.timeout(60_000) });
    } catch {
      throw new Error("Couldn't reach your system. Check the internet connection and TSM_API_URL.");
    }
  }

  private async signIn() {
    const { email, password } = this.settings;
    const reply = await this.send('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if ([400, 401, 403].includes(reply.status)) {
      throw new SignInRefused('Your system refused the sign-in. Stop the app, run npm run connect, then start it again.');
    }
    this.cookies = reply.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');
    if (!reply.ok || !this.cookies) throw new Error(`Your system answered the sign-in with an error (${reply.status}).`);
  }

  private async list(kind: 'clients' | 'stores'): Promise<Record<string, unknown>[]> {
    const read = () => this.send(`/${kind}?fetchAll=true`, { headers: { Cookie: this.cookies } });
    if (!this.cookies) await this.signIn();
    let reply = await read();
    if (reply.status === 401) { // the session ran out
      await this.signIn();
      reply = await read();
    }
    if (!reply.ok) throw new Error(`Your system answered the list of ${kind} with an error (${reply.status}).`);
    const body = await reply.json().catch(() => null) as Record<string, unknown> | null;
    if (!Array.isArray(body?.payload)) throw new Error(`Your system sent something other than a list of ${kind}.`);
    return asRows(body.payload, 100_000).map(asRow);
  }
}
