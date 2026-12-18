// Pop-ups for the quotations made from Gmail drafts: on the computer while the app is open, and in the corner of the app.
import { api, say } from './api';

export interface GmailRow {
  subject: string;
  quote_id: number | null;
  problem: string | null;
  at: string;
  kind: string | null;
  work_order: string | null;
}

export interface GmailStatus {
  enabled: boolean;
  account: string | null;
  last: { at: string; problem: string | null } | null;
  recent: GmailRow[];
}

const EVERY = 20_000;

/** The words of the pop-up for one row. */
export function newsOf(row: GmailRow): { title: string; body: string } {
  if (row.problem) return { title: 'A Gmail draft needs a look', body: `${row.subject}: ${row.problem}` };
  const what = row.kind === 'increase' ? 'Increase' : 'Quotation';
  return { title: `${what} ${row.work_order ?? ''} attached`.replace(/\s+/g, ' '), body: `It is in your Gmail draft: ${row.subject}` };
}

export const canPopUp = () => typeof window !== 'undefined' && 'Notification' in window;

/** Asks the browser once to allow pop-ups. True when they are allowed. */
export async function allowPopUps(): Promise<boolean> {
  if (!canPopUp()) return false;
  if (Notification.permission === 'default') await Notification.requestPermission();
  return Notification.permission === 'granted';
}

/** Looks every 20 seconds for new quotations from Gmail and shows a pop-up for each. Returns a stop function. */
export function watchGmail(open: (path: string) => void): () => void {
  let seen = '';
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const look = async () => {
    try {
      const status = await api<GmailStatus>('/gmail');
      if (!status.enabled) return; // looked at again in a while, in case it gets set up
      const newest = status.recent[0]?.at ?? '';
      if (!seen) { seen = newest || new Date().toISOString(); return; } // what was there before this page opened isn't news
      const fresh = status.recent.filter((row) => row.at > seen).reverse();
      if (newest > seen) seen = newest;
      for (const row of fresh) {
        const { title, body } = newsOf(row);
        say(`${title}. ${row.problem ? 'See the note at the top of the draft.' : ''}`.trim(), Boolean(row.problem));
        if (canPopUp() && Notification.permission === 'granted') {
          // The same tag in several open tabs shows one pop-up
          const popUp = new Notification(title, { body, icon: '/icon.png', tag: `gmail-${row.at}` });
          popUp.onclick = () => {
            window.focus();
            if (row.quote_id) open(`/quotes/${row.quote_id}`);
            popUp.close();
          };
        }
      }
    } catch {
      // The back end restarting: try again next time
    } finally {
      if (!stopped) timer = setTimeout(() => void look(), EVERY);
    }
  };
  void look();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
