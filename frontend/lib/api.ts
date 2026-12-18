import { ask } from './ask';

const OFFLINE = "Can't reach the back end. It may still be starting. Wait a moment and try again.";

function signInAgain() {
  const { pathname, search } = window.location;
  if (pathname !== '/login') window.location.assign(`/login?next=${encodeURIComponent(pathname + search)}`);
}

async function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  let reply: Response;
  const form = body instanceof FormData; // files: the browser sets the type itself
  try {
    reply = await fetch(`/api${path}`, {
      method,
      headers: body === undefined || form ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (reply.status === 204) return undefined as T;
  if (reply.status === 413) throw new Error('That is too much to send at once. Leave out some files or make them smaller.');
  const answer = await reply.json().catch(() => null);
  if (reply.ok) return answer as T;
  if (reply.status === 401) {
    // Only leaves the page while loading something. During a save, what was typed stays on the screen.
    if (method === 'GET') {
      signInAgain();
      return new Promise<T>(() => undefined); // the sign-in page is on its way
    }
    throw new Error('You are signed out. Open this app in a new tab, sign in, then try again here.');
  }
  if (!answer) throw new Error(OFFLINE);
  throw new Error(reply.status < 500 && typeof answer.message === 'string'
    ? answer.message
    : 'Something went wrong. Check the back end messages in the terminal.');
}

/**
 * Sends a request to the back end and returns its answer, or throws a readable error.
 * Loading waits up to 20 seconds for a back end that is still starting. Saving never
 * repeats by itself, so nothing can be saved twice.
 */
export async function api<T = void>(path: string, method = 'GET', body?: unknown): Promise<T> {
  for (let tries = method === 'GET' ? 20 : 0; ; tries -= 1) {
    try {
      return await send<T>(path, method, body);
    } catch (error) {
      if (tries <= 0 || (error as Error).message !== OFFLINE) throw error;
      await new Promise((resolve) => { setTimeout(resolve, 1000); });
    }
  }
}

/** Shows a short message in the corner of the screen. */
export function say(text: string, bad = false) {
  window.dispatchEvent(new CustomEvent('say', { detail: { text, bad } }));
}

export function sayError(error: unknown) {
  say(error instanceof Error ? error.message : String(error), true);
}

/** True while a form has changes that aren't saved. The menu asks before leaving. */
export const unsaved = { now: false };
export const okToLeave = async () => !unsaved.now || ask({
  title: 'Leave without saving?', text: 'Your changes to this page will be lost.', action: 'Leave', danger: true,
});

/** Today on this computer, such as "2026-12-16". */
export function today(): string {
  const day = new Date();
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/** "2026-12-16" becomes "12/16/2026", as in the Total Site Management system. */
export function shortDate(value: string): string {
  if (!value) return '';
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC',
  });
}

const SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£' };

/** Adds up totals, separately for each currency. */
export function addUp(rows: { currency: string; total: string }[]): string {
  const sums = new Map<string, { units: number; places: number }>();
  for (const { currency, total } of rows) {
    const places = total.split('.')[1]?.length ?? 0;
    const units = (sums.get(currency)?.units ?? 0) + Math.round(Number(total) * 10 ** places);
    sums.set(currency, { units, places });
  }
  return [...sums].map(([currency, { units, places }]) =>
    money((units / 10 ** places).toFixed(places), currency)).join(' + ');
}

export function money(value: string, currency: string): string {
  const [whole, decimals] = value.replace('-', '').split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return (SYMBOLS[currency] ?? `${currency} `) + grouped + (decimals ? `.${decimals}` : '');
}
