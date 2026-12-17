'use client';

import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { api, sayError } from '@/lib/api';
import { mergeClients } from '@/lib/mergeClients';
import type { Client } from '@/lib/types';

const count = (n: number | undefined, word: string) => `${n || 'no'} ${word}${n === 1 ? '' : 's'}`;

/** Suggests clients that look like the same company. Nothing is merged without a click. */
export function SameClients({ pairs, onDone }: { pairs: [Client, Client][]; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!pairs.length) return null;

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); } catch (error) { sayError(error); }
    setBusy(false);
    onDone();
  };

  return (
    <section className="same-clients" aria-labelledby="same-title">
      <h2 id="same-title"><Icon name="alert" />Possible duplicate clients</h2>
      <p className="hint">Keep one name and the other is deleted. Its quotations, invoices and stores move to the name you keep.</p>
      {pairs.map(([a, b]) => (
        <div key={`${a.id} ${b.id}`} className="same-pair">
          {[[a, b], [b, a]].map(([keep, other]) => (
            <div key={keep.id}>
              <strong>{keep.name}</strong>
              <small>{count(keep.quotes, 'quotation')}, {count(keep.stores, 'store')}{keep.source_id ? ', from your system' : ''}</small>
              <button type="button" disabled={busy} onClick={() => run(() => mergeClients(keep, other))}>Keep this name</button>
            </div>
          ))}
          <button type="button" disabled={busy}
            onClick={() => run(() => api('/clients/distinct', 'POST', { a: a.id, b: b.id }))}>Not duplicates</button>
        </div>
      ))}
    </section>
  );
}
