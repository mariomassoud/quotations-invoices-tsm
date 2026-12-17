'use client';

import { useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { api, money, say, shortDate } from '@/lib/api';
import type { QuoteSummary } from '@/lib/types';

interface Props {
  groups: QuoteSummary[][];
  onClose: () => void;
  onDeleted: (ids: number[]) => void;
}

/** Shows the quotations that are copies. The older ones start ticked; nothing goes until you press Delete. */
export function QuoteCopies({ groups, onClose, onDeleted }: Props) {
  const [ticked, setTicked] = useState(() => new Set(groups.flatMap(([, ...older]) => older.map((q) => q.id))));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const toggle = (id: number) => setTicked((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const remove = async () => {
    setBusy(true);
    const ids = [...ticked];
    try {
      await api('/quotes/delete', 'POST', { ids });
      say(`${ids.length} ${ids.length === 1 ? 'quotation' : 'quotations'} deleted.`);
      onDeleted(ids);
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="Delete duplicate quotations" onClose={onClose}
      subtitle="These have the same work order, client, store and amounts. The newest of each is kept unless you tick it.">
      {(leave) => (
      <>
      <div className="copies">
        {groups.map((group) => (
          <section key={group[0].id}>
            <h3>{group[0].work_order}<span>{group[0].client || 'No client'}</span></h3>
            {group.map((q, n) => (
              <div key={q.id} className="copy">
                <label>
                  <input type="checkbox" checked={ticked.has(q.id)} onChange={() => toggle(q.id)} />
                  {n === 0 ? 'Newest' : 'Older copy'}, dated {shortDate(q.date)}
                </label>
                <span className="num">{money(q.total, q.currency)}</span>
                <a href={`/quotes/${q.id}`} target="_blank" rel="noreferrer">Open</a>
              </div>
            ))}
          </section>
        ))}
      </div>
      {groups.some((group) => group.every((q) => ticked.has(q.id))) && (
        <p className="problem">You ticked every copy of a quotation, so none of it will be left.</p>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons">
        <button type="button" onClick={() => leave()}>Cancel</button>
        <button type="button" className="danger" disabled={busy || !ticked.size} onClick={remove}>
          Delete {ticked.size} {ticked.size === 1 ? 'quotation' : 'quotations'}
        </button>
      </div>
      </>
      )}
    </Dialog>
  );
}
