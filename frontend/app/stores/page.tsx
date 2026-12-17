'use client';

import { type ChangeEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { type Column, DataTable } from '@/components/DataTable';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/PageHeader';
import { Skeleton } from '@/components/Skeleton';
import { StoreDialog } from '@/components/StoreDialog';
import { api, say, sayError } from '@/lib/api';
import { ask } from '@/lib/ask';
import { storeCopies } from '@/lib/copies';
import { readImport } from '@/lib/importStores';
import { type ImportResult, type SyncStatus, refreshStores, summary } from '@/lib/refreshStores';
import type { Client, Store } from '@/lib/types';

const BATCH = 1000;

/** Sends the rows in batches, clients first so their details are there for the stores. */
async function sendImport(rows: Record<string, unknown>[]): Promise<ImportResult> {
  const sorted = [...rows.filter((row) => !row.locationKey), ...rows.filter((row) => row.locationKey)];
  const total: ImportResult = { storesAdded: 0, storesUpdated: 0, clientsAdded: 0 };
  for (let n = 0; n < sorted.length; n += BATCH) {
    const result = await api<ImportResult>('/stores/import', 'POST', { rows: sorted.slice(n, n + BATCH) });
    total.storesAdded += result.storesAdded;
    total.storesUpdated += result.storesUpdated;
    total.clientsAdded += result.clientsAdded;
  }
  return total;
}

export default function StoresPage() {
  const [stores, setStores] = useState<Store[] | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [search, setSearch] = useState('');
  const [clientId, setClientId] = useState('');
  const [editing, setEditing] = useState<Store | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [sync, setSync] = useState<SyncStatus | null>(null);

  const load = useCallback(() => {
    Promise.all([api<Store[]>('/stores'), api<Client[]>('/clients'), api<SyncStatus>('/stores/sync')])
      .then(([allStores, allClients, status]) => { setStores(allStores); setClients(allClients); setSync(status); })
      .catch(sayError);
  }, []);
  useEffect(load, [load]);
  const copies = useMemo(() => storeCopies(stores ?? []), [stores]);

  const importFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const files = [...(input.files ?? [])];
    if (!files.length) return;
    setBusy(true);
    try {
      const lists = await Promise.all(files.map(async (file) => readImport(file.name, await file.text())));
      say(`Import finished. ${summary(await sendImport(lists.flat()))}`);
      load();
    } catch (error) { sayError(error); }
    input.value = '';
    setBusy(false);
  };

  const syncNow = async () => {
    setBusy(true);
    try {
      say((await refreshStores()).message);
    } catch (error) { sayError(error); }
    load();
    setBusy(false);
  };

  const removeCopies = async () => {
    const names = copies.slice(0, 5).map((s) => s.name).join(', ') + (copies.length > 5 ? ` and ${copies.length - 5} more` : '');
    if (!await ask({
      title: `Delete ${copies.length} duplicate ${copies.length === 1 ? 'store' : 'stores'}?`,
      text: `${names}. The matching store stays in the list, and quotations are not changed. This can't be undone.`,
      action: 'Delete',
      danger: true,
    })) return;
    try {
      await api('/stores/delete', 'POST', { ids: copies.map((s) => s.id) });
      say('Duplicate stores deleted.');
      load();
    } catch (error) { sayError(error); }
  };

  if (!stores) return <><PageHeader title="Stores" /><Skeleton /></>;

  const names = new Map(clients.map((c) => [c.id, c.name]));
  const wanted = search.trim().toLowerCase();
  const found = stores.filter((s) => (!clientId || s.client_ids.includes(Number(clientId)))
    && [s.name, s.number, s.address, s.phone, s.contact].join(' ').toLowerCase().includes(wanted));

  const clientNames = (store: Store) => store.client_ids.map((id) => names.get(id)).filter(Boolean).join(', ');
  const columns: Column<Store>[] = [
    { key: 'name', label: 'Store', sort: (s) => s.name, className: 'main', render: (s) => s.name },
    { key: 'number', label: 'Number', sort: (s) => s.number, render: (s) => s.number || '--' },
    { key: 'address', label: 'Address', className: 'lines', render: (s) => s.address || '--' },
    {
      key: 'contact', label: 'Contact',
      render: (s) => <>{s.contact || s.phone || '--'}{s.contact && s.phone && <small>{s.phone}</small>}</>,
    },
    { key: 'clients', label: 'Clients', sort: clientNames, render: (s) => clientNames(s) || '--' },
  ];

  return (
    <div className="fill">
      <PageHeader title="Stores" count={stores.length} note={sync?.configured && sync.finished_at && (
        <span className="status">
          Updated {new Date(sync.finished_at).toLocaleString('en-US', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
        </span>
      )}>
        <label className={`button file ${busy ? 'busy' : ''}`}><Icon name="upload" />Import from a file
          <input type="file" accept=".json,.txt,application/json" multiple disabled={busy} onChange={importFiles} />
        </label>
        <button type="button" disabled={busy} aria-busy={busy} onClick={syncNow}><Icon name="refresh" />{busy ? 'Refreshing…' : 'Refresh stores'}</button>
        <button type="button" className="primary" onClick={() => setEditing('new')}><Icon name="plus" />Add store</button>
      </PageHeader>
      <div className="toolbar">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search stores"
          placeholder="Search by name, number, city, or ZIP..." />
        <select name="client" aria-label="Client" value={clientId} onChange={(e) => setClientId(e.target.value)}>
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {sync?.configured && sync.problem && (
        <div className="notice bad" role="alert"><Icon name="stop" /><p>The last update didn&apos;t work. {sync.problem}</p></div>
      )}
      {copies.length > 0 && (
        <div className="notice">
          <Icon name="alert" />
          <p>{copies.length === 1 ? '1 store you added is' : `${copies.length} stores you added are`} already in the list with the same name and address.</p>
          <button type="button" onClick={removeCopies}>Delete duplicates</button>
        </div>
      )}
      <DataTable name="stores" columns={columns} rows={found} filter={`${wanted} ${clientId}`} onOpen={setEditing}
        empty={stores.length ? 'No stores match that search.'
          : 'No stores yet. Import the store list from your system, or add stores one by one. You can then search for them while writing a quotation.'} />
      {editing && (
        <StoreDialog store={editing === 'new' ? null : editing} clients={clients}
          onDone={() => { setEditing(null); load(); }} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
