'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { Section } from '@/components/Section';
import { api, say, sayError } from '@/lib/api';
import { allowPopUps, canPopUp, type GmailStatus as Status } from '@/lib/gmailNews';

const when = (value: string) =>
  new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Quotations made from Gmail drafts: how to use it, the last check, and what it made. */
export function GmailQuotes() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [popUps, setPopUps] = useState<NotificationPermission | 'none'>('default');
  useEffect(() => { setPopUps(canPopUp() ? Notification.permission : 'none'); }, []);
  const turnOn = async () => {
    await allowPopUps();
    setPopUps(Notification.permission);
    if (Notification.permission === 'granted') new Notification('Pop-ups are on', { body: 'You will see one when a quotation is attached to a Gmail draft.', icon: '/icon.png' });
  };
  const load = () => api<Status>('/gmail').then(setStatus).catch(sayError);
  useEffect(() => { void load(); }, []);

  const checkNow = async () => {
    setBusy(true);
    try {
      const result = await api<{ done: number; problem: string | null }>('/gmail/check', 'POST');
      if (result.problem) say(result.problem, true);
      else say(result.done ? `${result.done} quotation${result.done === 1 ? '' : 's'} made.` : 'No new proposal in the drafts.');
      await load();
    } catch (error) { sayError(error); } finally { setBusy(false); }
  };

  return (
    <Section title="Quotations from Gmail"
      hint="Write the proposal or increase in a reply to the work order email and close the draft. About 2 minutes later the quotation PDF is attached to the draft. Nothing is sent.">
      {!status ? <p className="hint">Loading…</p> : (
        <div className="gmail-quotes">
          {!status.enabled && (
            <p className="hint">
              Not set up yet. Choose the Gmail account to read with <code>npm run gmail</code> on your computer
              (online: <code>bash live.sh gmail</code>), then restart the app.
            </p>
          )}
          {status.enabled && status.account && <p>Reading the Gmail of <b>{status.account}</b>. Write the reply drafts in that account.</p>}
          {status.enabled && (
            <p className="hint">
              Only reply drafts with a breakdown and a total get a quotation. Change the draft and close it again to redo the PDF.
              If something is missing, a yellow note at the top of the draft says what: fix it, delete the note and close the draft.
            </p>
          )}
          {status.last && (
            <p className={status.last.problem ? 'problem' : 'hint'}>
              Last check {when(status.last.at)}{status.last.problem ? `: ${status.last.problem}` : ', all good.'}
            </p>
          )}
          {status.enabled && popUps === 'granted' && <p className="hint">Pop-ups are on: you see one on this computer when a quotation is attached, while the app is open in a tab.</p>}
          {status.enabled && popUps === 'denied' && (
            <p className="hint">Pop-ups are blocked in this browser. To allow them, click the icon left of the address, turn on Notifications, and reload.</p>
          )}
          {status.enabled && (
            <div className="buttons">
              <button type="button" disabled={busy} onClick={checkNow}><Icon name="refresh" />{busy ? 'Checking…' : 'Check Gmail now'}</button>
              {popUps === 'default' && <button type="button" onClick={turnOn}><Icon name="mail" />Turn on pop-ups</button>}
            </div>
          )}
          {status.recent.length > 0 && (
            <ul className="gmail-recent">
              {status.recent.map((row) => (
                <li key={`${row.at}${row.subject}`}>
                  <span className="when">{when(row.at)}</span>
                  <span className="what">
                    {row.quote_id ? <Link href={`/quotes/${row.quote_id}`}>{row.subject || 'Quotation'}</Link> : row.subject || '(no subject)'}
                    {row.problem && <small>{row.problem}</small>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}
