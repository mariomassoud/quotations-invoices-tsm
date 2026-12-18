'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Badge, KindBadge } from '@/components/Badge';
import { type Column, DataTable } from '@/components/DataTable';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/PageHeader';
import { Skeleton } from '@/components/Skeleton';
import { QuoteCopies } from '@/components/QuoteCopies';
import { addUp, api, money, say, sayError, shortDate } from '@/lib/api';
import { ask } from '@/lib/ask';
import { rememberList } from '@/lib/back';
import { quoteCopies } from '@/lib/copies';
import type { Client, QuoteSummary } from '@/lib/types';

const count = (n: number) => `${n} ${n === 1 ? 'quotation' : 'quotations'}`;

// The cards above the list: each adds up some of the quotations, and shows only those when clicked
const CARDS: { key: string; name: string; tone?: string; has: (q: QuoteSummary) => boolean }[] = [
  { key: '', name: 'All', has: () => true },
  { key: 'quotation', name: 'Quotations', has: (q) => q.kind === 'quotation' },
  { key: 'increase', name: 'Increases', tone: 'warning', has: (q) => q.kind === 'increase' },
  { key: 'incomplete', name: 'Incomplete', tone: 'error', has: (q) => Boolean(q.missing) },
];

// Kept while the app is open, so going back shows the list straight away, where you left it
let last: { quotes: QuoteSummary[]; clients: Client[] } | null = null;

function QuotesPage() {
  const router = useRouter();
  const clientId = useSearchParams().get('client') ?? ''; // in the address, so Back keeps the filter
  const [quotes, setQuotes] = useState<QuoteSummary[] | null>(() => last?.quotes ?? null);
  const [clients, setClients] = useState<Client[]>(() => last?.clients ?? []);
  const [search, setSearch] = useState('');
  const [card, setCard] = useState('');
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [reviewing, setReviewing] = useState(false);

  useEffect(() => rememberList('quote'), [clientId]);
  useEffect(() => {
    Promise.all([api<QuoteSummary[]>('/quotes'), api<Client[]>('/clients')])
      .then(([allQuotes, allClients]) => {
        last = { quotes: allQuotes, clients: allClients };
        setQuotes(allQuotes);
        setClients(allClients);
      })
      .catch(sayError);
  }, []);
  const copies = useMemo(() => quoteCopies(quotes ?? []), [quotes]);

  if (!quotes) return <><PageHeader title="Quotations" /><Skeleton /></>;
  if (!quotes.length) {
    return (
      <>
        <PageHeader title="Quotations" />
        <section className="card start">
          <h2>No quotations yet</h2>
          <p className="hint">Fill in your <Link href="/company">company details</Link> first. They go at the top of every quotation.</p>
          <Link href="/quotes/new" className="button primary"><Icon name="plus" />New quotation</Link>
        </section>
      </>
    );
  }

  const client = clients.find((c) => String(c.id) === clientId);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = quotes.filter((q) => {
    const all = [q.work_order, q.client, q.contact, q.store_name, q.store_address, q.subject].join(' ').toLowerCase();
    return (!clientId || String(q.client_id) === clientId) && words.every((word) => all.includes(word));
  });
  const found = matching.filter((CARDS.find((c) => c.key === card) ?? CARDS[0]).has);
  const chosen = found.filter((q) => ticked.has(q.id)); // only what you can see gets deleted
  const clear = () => {
    setSearch('');
    setCard('');
    router.replace('/', { scroll: false });
  };
  const tick = (ids: number[], on: boolean) => setTicked((old) => {
    const next = new Set(old);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    return next;
  });

  const forget = (ids: number[]) => {
    const left = quotes.filter((q) => !ids.includes(q.id));
    last = { quotes: left, clients };
    setQuotes(left);
    setTicked(new Set());
    setReviewing(false);
  };
  const remove = async (list: QuoteSummary[]) => {
    const [one] = list;
    const sure = await ask({
      title: list.length > 1 ? `Delete ${count(list.length)}?` : `Delete ${one.work_order || 'this quotation'}?`,
      text: list.length > 1
        ? `They add up to ${addUp(list)}. This can't be undone.`
        : `${[one.client, one.store_name, money(one.total, one.currency)].filter(Boolean).join(', ')}. This can't be undone.`,
      action: 'Delete',
      danger: true,
    });
    if (!sure) return;
    try {
      const ids = list.map((q) => q.id);
      await api('/quotes/delete', 'POST', { ids });
      forget(ids);
      say(list.length > 1 ? `${count(list.length)} deleted.` : 'Quotation deleted.');
    } catch (error) { sayError(error); }
  };

  const columns: Column<QuoteSummary>[] = [
    {
      key: 'order', label: 'Work order', sort: (q) => q.work_order, className: 'main order',
      render: (q) => <><Link href={`/quotes/${q.id}`}>{q.work_order || 'No number yet'}</Link>{q.subject && <small>{q.subject}</small>}</>,
    },
    {
      key: 'kind', label: 'Type', sort: (q) => q.kind, render: (q) => (
        <>
          <KindBadge kind={q.kind} />
          {q.invoices.map((invoice) => (
            <small key={invoice.id}><Link href={`/invoices/${invoice.id}`}>{invoice.number || 'Invoice'}</Link></small>
          ))}
        </>
      ),
    },
    {
      key: 'client', label: 'Client / Store', sort: (q) => q.client,
      render: (q) => (
        <>
          <span className="strong">{q.client || 'No client yet'}</span>
          <small>{[q.store_name, q.store_address.replace(/\n/g, ', ')].filter(Boolean).join(', ') || 'No store yet'}</small>
        </>
      ),
    },
    {
      key: 'parts', label: 'Breakdown', className: 'parts',
      render: (q) => (q.parts.length > 1
        ? q.parts.map((part, n) => (
          <small key={n}><span>{part.title || `Part ${n + 1}`}</span><span>{money(part.total, q.currency)}</span></small>
        ))
        : <small>{q.lines.length} {q.lines.length === 1 ? 'line' : 'lines'}</small>),
    },
    { key: 'total', label: 'Amount', num: true, sort: (q) => Number(q.total), render: (q) => <b>{money(q.total, q.currency)}</b> },
    { key: 'date', label: 'Date', sort: (q) => q.date, className: 'day', render: (q) => shortDate(q.date) || '--' },
    {
      key: 'pdf', label: 'PDF',
      render: (q) => (q.missing
        ? <><Badge tone="error">Incomplete</Badge><small>{q.missing}</small></>
        : <a className="pdf" href={`/api/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer"><Icon name="file" size={15} />Open</a>),
    },
    {
      key: 'actions', label: 'Actions', className: 'row-actions',
      render: (q) => (
        <>
          <Link href={`/quotes/${q.id}`} className="tool edit" title="Edit" aria-label={`Edit ${q.work_order || 'quotation'}`}><Icon name="pencil" size={15} /></Link>
          <Link href={`/invoices/new?quote=${q.id}`} className="tool edit" title="Create invoice"
            aria-label={`Create invoice from ${q.work_order || 'quotation'}`}><Icon name="receipt" size={15} /></Link>
          <button type="button" className="tool remove" title="Delete" aria-label={`Delete ${q.work_order || 'quotation'}`}
            onClick={() => remove([q])}><Icon name="trash" size={15} /></button>
        </>
      ),
    },
  ];

  return (
    <div className="fill">
      <PageHeader title={client ? client.name : 'Quotations'} count={matching.length}>
        <Link href="/quotes/new" className="button primary"><Icon name="plus" />New quotation</Link>
      </PageHeader>
      <div className="kpis" role="group" aria-label="Show">
        {CARDS.map(({ key, name, tone, has }) => {
          const list = matching.filter(has);
          return (
            <button key={key} type="button" aria-pressed={card === key} className={list.length ? tone : undefined} onClick={() => setCard(key)}>
              <span>{name}</span><strong>{list.length}</strong><small>{addUp(list) || '$0.00'}</small>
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
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search quotations"
              placeholder="Search by work order, client, store, address..." />
            <select name="client" aria-label="Client" value={clientId}
              onChange={(e) => router.replace(e.target.value ? `/?client=${e.target.value}` : '/', { scroll: false })}>
              <option value="">All clients</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {(clientId || card || search) && <button type="button" onClick={clear}>Clear filters</button>}
          </div>
        )}
      {copies.length > 0 && (
        <div className="notice">
          <Icon name="alert" />
          <p>{count(copies.reduce((sum, group) => sum + group.length - 1, 0))} {copies.length === 1 && copies[0].length === 2 ? 'is a copy' : 'are copies'} of another one.</p>
          <button type="button" onClick={() => setReviewing(true)}>Review duplicates</button>
        </div>
      )}
      <DataTable name="quotations" columns={columns} rows={found} filter={`${search} ${clientId} ${card}`}
        empty="Nothing matches these filters." onOpen={(q) => router.push(`/quotes/${q.id}`)} ticked={ticked} onTick={tick} />
      {reviewing && copies.length > 0 && (
        <QuoteCopies groups={copies} onClose={() => setReviewing(false)} onDeleted={forget} />
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense><QuotesPage /></Suspense>;
}
