import { HttpException, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseService } from './database.service';
import { checkPassword, cleanEmail, hashPassword, passwordProblem } from './passwords';
import { asRow, fail } from './quote';

export interface User {
  id: number;
  name: string;
  email: string;
}

const COOKIE = 'quotations_session';
const DAY = 86_400;
const LASTS = 30 * DAY; // seconds a sign-in lasts. Using the app keeps it going.
const WINDOW = 60_000; // how long wrong tries count
const TRIES = { account: 10, address: 30 };

// The only addresses that answer without a sign-in
const OPEN = new Set(['POST /api/auth/login', 'POST /api/auth/logout', 'GET /api/auth/me']);

const live = () => process.env.NODE_ENV === 'production';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  private readonly tries = new Map<string, { count: number; until: number }>();
  private hasUsers = false;

  constructor(private readonly db: DatabaseService) {}

  /**
   * On your own computer the app stays open until the first user is added with "npm run user".
   * Online (NODE_ENV=production) it always needs a sign-in.
   */
  async isOpen(): Promise<boolean> {
    if (live()) return false;
    if (!this.hasUsers) this.hasUsers = (await this.db.query('SELECT 1 FROM users LIMIT 1')).length > 0;
    return !this.hasUsers;
  }

  /** Runs before every request. Nothing but the sign-in itself answers to a stranger. */
  async protect(request: IncomingMessage, response: ServerResponse, next: (error?: unknown) => void) {
    try {
      const path = (request.url ?? '').split('?')[0];
      if (OPEN.has(`${request.method} ${path}`) || await this.isOpen() || await this.user(request, response)) {
        next();
        return;
      }
      response.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ statusCode: 401, message: 'Sign in to continue.' }));
    } catch (error) {
      next(error);
    }
  }

  async login(body: unknown, request: IncomingMessage, response: ServerResponse): Promise<User> {
    const { email: typed, password } = asRow(body);
    const email = cleanEmail(typed);
    const address = this.address(request);
    const keys: [string, number][] = [[`${address} ${email}`, TRIES.account], [address, TRIES.address]];
    this.count(keys); // before checking, so many tries at once don't slip through

    const [found] = await this.db.query<User & { password: string }>(
      'SELECT id, name, email, password FROM users WHERE email = $1', [email]);
    const right = typeof password === 'string' && password.length <= 200 && await checkPassword(password, found?.password ?? null);
    if (!right) throw new HttpException('That email or password is not right.', 400);

    for (const [key] of keys) this.tries.delete(key);
    const token = randomBytes(32).toString('base64url');
    await this.db.query('DELETE FROM sessions WHERE expires_at < now()');
    await this.db.query(
      `INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, now() + $3::int * interval '1 second')`,
      [digest(token), found.id, LASTS]);
    this.setCookie(response, token, LASTS);
    return { id: found.id, name: found.name, email: found.email };
  }

  async logout(request: IncomingMessage, response: ServerResponse) {
    const token = this.token(request);
    if (token) await this.db.query('DELETE FROM sessions WHERE token = $1', [digest(token)]);
    this.setCookie(response, '', 0);
  }

  /** Needs the current password, so an unlocked computer isn't enough. Signs out everywhere else. */
  async changePassword(body: unknown, request: IncomingMessage, response: ServerResponse) {
    const user = await this.user(request, response);
    if (!user) fail('Nobody is signed in.');
    const { current, next } = asRow(body);
    const key = `password ${user.id}`;
    this.count([[key, TRIES.account]]);
    const [{ password }] = await this.db.query<{ password: string }>('SELECT password FROM users WHERE id = $1', [user.id]);
    if (typeof current !== 'string' || current.length > 200 || !await checkPassword(current, password)) {
      fail('The current password is not right.');
    }
    this.tries.delete(key);
    if (typeof next !== 'string') fail('Type the new password.');
    const problem = next === current ? 'Choose a password that is different from the current one.' : passwordProblem(next);
    if (problem) fail(problem);
    await this.db.query('UPDATE users SET password = $1 WHERE id = $2', [await hashPassword(next), user.id]);
    await this.db.query('DELETE FROM sessions WHERE user_id = $1 AND token <> $2', [user.id, digest(this.token(request))]);
  }

  /** Who is signed in, or null. */
  async user(request: IncomingMessage, response: ServerResponse): Promise<User | null> {
    const token = this.token(request);
    if (!token) return null;
    const [found] = await this.db.query<User & { ending: boolean }>(
      `SELECT u.id, u.name, u.email, s.expires_at < now() + $2::int * interval '1 second' AS ending
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND s.expires_at > now()`,
      [digest(token), LASTS / 2]);
    if (!found) return null;
    if (found.ending) {
      await this.db.query(`UPDATE sessions SET expires_at = now() + $2::int * interval '1 second' WHERE token = $1`, [digest(token), LASTS]);
      this.setCookie(response, token, LASTS);
    }
    return { id: found.id, name: found.name, email: found.email };
  }

  private token(request: IncomingMessage): string {
    const cookies = (request.headers.cookie ?? '').split(';').map((cookie) => cookie.trim());
    return cookies.find((cookie) => cookie.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
  }

  private setCookie(response: ServerResponse, token: string, seconds: number) {
    response.setHeader('Set-Cookie',
      `${COOKIE}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${live() ? '; Secure' : ''}`);
  }

  /** Online, the web server in front passes on the visitor's address. */
  private address(request: IncomingMessage): string {
    const forwarded = live() ? String(request.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
    return forwarded || request.socket.remoteAddress || 'unknown';
  }

  private count(keys: [string, number][]) {
    const now = Date.now();
    if (this.tries.size > 5000) for (const [key, { until }] of this.tries) if (until < now) this.tries.delete(key);
    for (const [key, most] of keys) {
      const before = this.tries.get(key);
      const tries = before && before.until > now ? before : { count: 0, until: now + WINDOW };
      tries.count += 1;
      this.tries.set(key, tries);
      if (tries.count > most) throw new HttpException('Too many tries. Wait 1 minute and try again.', 429);
    }
  }
}
