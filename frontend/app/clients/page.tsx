'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/Badge';
import { ClientDialog } from '@/components/ClientDialog';
import { type Column, DataTable } from '@/components/DataTable';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/PageHeader';
import { SameClients } from '@/components/SameClients';
import { api, sayError } from '@/lib/api';
import type { Client } from '@/lib/types';

const COLUMNS: Column<Client>[] = [
  { key: 'name', label: 'Name', sort: (c) => c.name, className: 'main', render: (c) => c.name },
  { key: 'address', label: 'Address', className: 'lines', render: (c) => c.address || '--' },
  {
    key: 'email', label: 'Contact', sort: (c) => c.contact || c.email || '~',
    render: (c) => <>{c.contact || c.email || '--'}{c.contact && c.email && <small>{c.email}</small>}</>,
  },
  { key: 'phone', label: 'Phone', className: 'day', render: (c) => c.phone || '--' },
  {
    key: 'stores', label: 'Stores', sort: (c) => c.stores ?? 0,
    render: (c) => <Badge>{c.stores ?? 0} {c.stores === 1 ? 'store' : 'stores'}</Badge>,
  },
  {
    key: 'quotes', label: 'Quotations', sort: (c) => c.quotes ?? 0,
    render: (c) => (c.quotes ? <Link href={`/?client=${c.id}`}>View {c.quotes}</Link> : '--'),
  },
  {
    key: 'invoices', label: 'Invoices', sort: (c) => c.invoices ?? 0,
    render: (c) => (
      <>
        {c.invoices ? <Link href={`/invoices?client=${c.id}`}>View {c.invoices}</Link> : '--'}
        {c.invoice_code && <small>INV-{c.invoice_code}</small>}
      </>
    ),
  },
];

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[] | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Client | 'new' | null>(null);

  const [pairs, setPairs] = useState<[Client, Client][]>([]);

  const load = useCallback(() => {
    Promise.all([api<Client[]>('/clients'), api<[Client, Client][]>('/clients/duplicates')])
      .then(([all, similar]) => { setClients(all); setPairs(similar); })
      .catch(sayError);
  }, []);
  useEffect(load, [load]);

  const done = () => {
    setEditing(null);
    load();
  };
  const wanted = search.trim().toLowerCase();
  const found = (clients ?? []).filter((c) =>
    [c.name, c.contact, c.email, c.phone, c.address].join(' ').toLowerCase().includes(wanted));

  return (
    <div className="fill">
      <PageHeader title="Clients" count={clients?.length}>
        <button type="button" className="primary" onClick={() => setEditing('new')}><Icon name="plus" />Add client</button>
      </PageHeader>
      <div className="toolbar">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, address, email, or phone..." aria-label="Search clients" />
      </div>
      <SameClients pairs={pairs} onDone={load} />
      <DataTable name="clients" columns={COLUMNS} rows={found} filter={wanted} onOpen={setEditing}
        loading={!clients}
        empty={clients?.length ? 'No clients match that search.' : 'No clients yet. Add one here, or while writing a quotation.'} />
      {editing && (
        <ClientDialog client={editing === 'new' ? null : editing} others={clients ?? []} onSaved={done} onDeleted={done}
          onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
