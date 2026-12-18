'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Badge } from '@/components/Badge';
import { DateFilter } from '@/components/DateFilter';
import { EmailDialog } from '@/components/EmailDialog';
import { type Column, DataTable } from '@/components/DataTable';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/PageHeader';
import { Skeleton } from '@/components/Skeleton';
import { addUp, api, money, say, sayError, shortDate } from '@/lib/api';
import { ask } from '@/lib/ask';
import { rememberList } from '@/lib/back';
import { PRESETS, inRange, previous, rangeText, readRange } from '@/lib/dates';
import type { Client, InvoiceSummary } from '@/lib/types';

const count = (n: number) => `${n} ${n === 1 ? 'invoice' : 'invoices'}`;

// The cards above the list: each adds up some of the invoices of the chosen dates, and shows only those when clicked
const CARDS: { key: string; name: string; tone?: string; has: (i: InvoiceSummary) => boolean }[] = [
  { key: '', name: 'All', has: () => true },
  { key: 'emailed', name: 'Emailed', has: (i) => Boolean(i.emailed_at) },
  { key: 'unsent', name: 'Not emailed', tone: 'warning', has: (i) => !i.missing && !i.emailed_at },
  { key: 'incomplete', name: 'Incomplete', tone: 'error', has: (i) => Boolean(i.missing) },
];

const sum = (list: InvoiceSummary[]) => list.reduce((total, i) => total + (Number(i.total) || 0), 0);

// Kept while the app is open, so going back shows the list straight away, where you left it
let last: { invoices: InvoiceSummary[]; clients: Client[] } | null = null;

function InvoicesPage() {
  const router = useRouter();
  const query = useSearchParams(); // the client and the dates are in the address, so Back keeps them
  const clientId = query.get('client') ?? '';
  // Today's invoices unless other dates are chosen; ?range=all shows all time. Clear filters goes back to today.
  const dates = readRange(query.get('range') ?? (query.get('from') ? null : 'today'), query.get('from'), query.get('to'));
  const [invoices, setInvoices] = useState<InvoiceSummary[] | null>(() => last?.invoices ?? null);
  const [clients, setClients] = useState<Client[]>(() => last?.clients ?? []);
  const [search, setSearch] = useState('');
  const [card, setCard] = useState('');
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [emailing, setEmailing] = useState<InvoiceSummary | null>(null);
  useEffect(() => rememberList('invoice'), [query]);

  /** Changes some of what is in the address, and keeps the rest. */
  const place = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(query.toString());
    for (const [name, value] of Object.entries(changes)) {
      if (value) next.set(name, value); else next.delete(name);
    }
    const text = next.toString();
    router.replace(text ? `/invoices?${text}` : '/invoices', { scroll: false });
  };

  useEffect(() => {
    Promise.all([api<InvoiceSummary[]>('/invoices'), api<Client[]>('/clients')])
      .then(([allInvoices, allClients]) => {
        last = { invoices: allInvoices, clients: allClients };
        setInvoices(allInvoices);
        setClients(allClients);
      })
      .catch(sayError);
  }, []);

  if (!invoices) return <><PageHeader title="Invoices" /><Skeleton /></>;
  if (!invoices.length) {
    return (
      <>
        <PageHeader title="Invoices" />
        <section className="card start">
          <h2>No invoices yet</h2>
          <p className="hint">Make one from a <Link href="/">quotation</Link> with Create invoice, or start with a blank one.</p>
          <Link href="/invoices/new" className="button primary"><Icon name="plus" />New invoice</Link>
        </section>
      </>
    );
  }

  const client = clients.find((c) => String(c.id) === clientId);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = invoices.filter((i) => {
    const all = [i.number, i.work_order, i.client, i.store_name, i.store_address].join(' ').toLowerCase();
    return (!clientId || String(i.client_id) === clientId) && words.every((word) => all.includes(word));
  });
  const { range } = dates;
  const dated = range ? matching.filter((i) => inRange(i.date, range)) : matching;
  const found = dated.filter((CARDS.find((c) => c.key === card) ?? CARDS[0]).has);

  // How the chosen dates compare with the same number of days just before
  const before = range ? previous(range) : null;
  const earlier = before ? matching.filter((i) => inRange(i.date, before)) : [];
  const change = before && sum(earlier) > 0 ? Math.round(((sum(dated) - sum(earlier)) / sum(earlier)) * 100) : null;
  const preset = PRESETS.find((p) => p.key === dates.key);

  // For the dots on the little calendar: the invoices of each day, for this client and search
  const perDay = new Map<string, { count: number; total: string }>();
  const byDay = new Map<string, InvoiceSummary[]>();
  for (const i of matching) if (i.date) byDay.set(i.date, [...byDay.get(i.date) ?? [], i]);
  for (const [day, list] of byDay) perDay.set(day, { count: list.length, total: addUp(list) });
  const chosen = found.filter((i) => ticked.has(i.id)); // only what you can see gets deleted
  const clear = () => {
    setSearch('');
    setCard('');
    router.replace('/invoices', { scroll: false });
  };
  const chooseDates = (choice: { range: string } | { from: string; to: string } | null) => {
    setCard('');
    if (!choice) place({ range: 'all', from: null, to: null });
    else if ('range' in choice) place({ range: choice.range, from: null, to: null });
    else place({ range: null, from: choice.from, to: choice.to === choice.from ? null : choice.to });
  };
  const tick = (ids: number[], on: boolean) => setTicked((old) => {
    const next = new Set(old);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    return next;
  });

  const remove = async (list: InvoiceSummary[]) => {
    const [one] = list;
    const sure = await ask({
      title: list.length > 1 ? `Delete ${count(list.length)}?` : `Delete ${one.number || 'this invoice'}?`,
      text: list.length > 1
        ? `They add up to ${addUp(list)}. This can't be undone.`
        : `${[one.client, one.store_name, money(one.total, one.currency)].filter(Boolean).join(', ')}. This can't be undone.`,
      action: 'Delete',
      danger: true,
    });
    if (!sure) return;
    try {
      const ids = list.map((i) => i.id);
      await api('/invoices/delete', 'POST', { ids });
      const left = invoices.filter((i) => !ids.includes(i.id));
      last = { invoices: left, clients };
      setInvoices(left);
      setTicked(new Set());
      say(list.length > 1 ? `${count(list.length)} deleted.` : 'Invoice deleted.');
    } catch (error) { sayError(error); }
  };

  const columns: Column<InvoiceSummary>[] = [
    {
      key: 'number', label: 'Invoice', sort: (i) => i.number, className: 'main order',
      render: (i) => (
        <>
          <Link href={`/invoices/${i.id}`}>{i.number || 'No number yet'}</Link>
          {i.emailed_at && <small className="sent"><Icon name="check" size={12} />Emailed {new Date(i.emailed_at).toLocaleDateString('en-US')}</small>}
        </>
      ),
    },
    { key: 'order', label: 'Work order', sort: (i) => i.work_order, className: 'day', render: (i) => i.work_order || '--' },
    {
      key: 'client', label: 'Client / Store', sort: (i) => i.client,
      render: (i) => (
        <>
          <span className="strong">{i.client || 'No client yet'}</span>
          <small>{[i.store_name, i.store_address.replace(/\n/g, ', ')].filter(Boolean).join(', ') || 'No store yet'}</small>
        </>
      ),
    },
    { key: 'total', label: 'Amount', num: true, sort: (i) => Number(i.total), render: (i) => <b>{money(i.total, i.currency)}</b> },
    { key: 'date', label: 'Date', sort: (i) => i.date, className: 'day', render: (i) => shortDate(i.date) || '--' },
    {
      key: 'files', label: 'Files', className: 'files',
      render: (i) => (i.missing
        ? <><Badge tone="error">Incomplete</Badge><small>{i.missing}</small></>
        : (
          <>
            <a className="pdf" href={`/api/invoices/${i.id}/pdf`} target="_blank" rel="noreferrer"><Icon name="file" size={15} />PDF</a>
            <a className="pdf" href={`/api/invoices/${i.id}/xlsx`} download><Icon name="table" size={15} />Excel</a>
          </>
        )),
    },
    {
      key: 'actions', label: 'Actions', className: 'row-actions',
      render: (i) => (
        <>
          {!i.missing && (
            <button type="button" className="tool" title="Email" aria-label={`Email ${i.number}`}
              onClick={() => setEmailing(i)}><Icon name="mail" size={15} /></button>
          )}
          <Link href={`/invoices/${i.id}`} className="tool edit" title="Edit" aria-label={`Edit ${i.number || 'invoice'}`}><Icon name="pencil" size={15} /></Link>
          <button type="button" className="tool remove" title="Delete" aria-label={`Delete ${i.number || 'invoice'}`}
            onClick={() => remove([i])}><Icon name="trash" size={15} /></button>
        </>
      ),
    },
  ];

  return (
    <div className="fill">
      <PageHeader title={client ? `Invoices, ${client.name}` : 'Invoices'} count={matching.length}>
        <Link href="/invoices/new" className="button primary"><Icon name="plus" />New invoice</Link>
      </PageHeader>
      <div className="kpis" role="group" aria-label="Show">
        {CARDS.map(({ key, name, tone, has }) => {
          const list = dated.filter(has);
          return (
            <button key={key} type="button" aria-pressed={card === key} className={list.length ? tone : undefined} onClick={() => setCard(key)}>
              <span>{key === '' ? range ? preset?.name ?? rangeText(range) : 'All time' : name}</span><strong>{list.length}</strong><small>{addUp(list) || '$0.00'}</small>
            </button>
          );
        })}
      </div>
      {chosen.length > 0
        ? (
          <div className="toolbar chosen">
            <strong>{count(chosen.length)} selected</strong><span>{addUp(chosen)}</span>
            <button type="button" className="danger" onClick={() => remove(chosen)}><Icon name="trash" />Delete</button>
            <button type="button" onClick={() => setTicked(new Set())}>Clear selection</button>
          </div>
        )
        : (
          <div className="toolbar">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search invoices"
              placeholder="Search by invoice, work order, client, store, address..." />
            <select name="client" aria-label="Client" value={clientId}
              onChange={(e) => place({ client: e.target.value || null })}>
              <option value="">All clients</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <DateFilter chosen={dates} perDay={perDay} onChoose={chooseDates} />
            {(clientId || card || search || dates.key !== 'today') && <button type="button" onClick={clear}>Clear filters</button>}
          </div>
        )}
      {range && (
        <p className="period" role="status">
          <Icon name="calendar" size={15} />
          <strong>{rangeText(range, range.from === range.to)}</strong>
          <span>{dated.length} {dated.length === 1 ? 'invoice' : 'invoices'}, {addUp(dated) || '$0.00'}</span>
          {before && (
            <span className={change === null ? 'muted' : change >= 0 ? 'up' : 'down'}
              title={`${rangeText(before)}: ${earlier.length} ${earlier.length === 1 ? 'invoice' : 'invoices'}, ${addUp(earlier) || '$0.00'}`}>
              {change === null
                ? `Nothing in ${rangeText(before)} to compare with`
                : `${change >= 0 ? '▲' : '▼'} ${Math.abs(change)}% vs ${rangeText(before)} (${addUp(earlier)})`}
            </span>
          )}
          {range.from === range.to && (
            <Link href={`/invoices/new?date=${range.from}`} className="new-on-day"><Icon name="plus" size={14} />New invoice on this day</Link>
          )}
        </p>
      )}
      <DataTable name="invoices" columns={columns} rows={found} filter={`${search} ${clientId} ${card}`}
        empty={range && !search && !clientId && !card
          ? `No invoices ${range.from === range.to ? `on ${rangeText(range, true)}` : `from ${rangeText(range)}`}.`
          : 'Nothing matches these filters.'}
        onOpen={(i) => router.push(`/invoices/${i.id}`)} ticked={ticked} onTick={tick} />
      {emailing && (
        <EmailDialog invoiceId={emailing.id} title={emailing.number} onClose={() => setEmailing(null)}
          onSent={(sent) => {
            const changed = invoices.map((i) => (i.id === emailing.id ? { ...i, emailed_at: sent[0]?.at ?? i.emailed_at } : i));
            last = { invoices: changed, clients };
            setInvoices(changed);
          }} />
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense><InvoicesPage /></Suspense>;
}
