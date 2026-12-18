'use client';

import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useLayoutEffect, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { Skeleton } from '@/components/Skeleton';
import { type Doc, type Loaded, PATH, QuoteForm, takeJustSaved } from '@/components/QuoteForm';
import { api, sayError, today } from '@/lib/api';
import type { Client, Company, Job, QuoteSummary, SavedInvoice, SavedQuote, Store } from '@/lib/types';

/**
 * Opens a saved quotation or invoice (/quotes/5), a blank one (/quotes/new), a copy
 * (/quotes/new?copy=5) or an invoice made from a quotation (/invoices/new?quote=5).
 */
async function load(doc: Doc, id: string, copy: string | null, quote: string | null, date: string | null): Promise<Loaded> {
  const from = id !== 'new' ? `${PATH[doc]}/${id}` : copy ? `${PATH[doc]}/${copy}` : quote ? `/quotes/${quote}` : null;
  const [quotes, clients, stores, company, saved] = await Promise.all([
    api<QuoteSummary[]>('/quotes'), api<Client[]>('/clients'), api<Store[]>('/stores'), api<Company>('/company'),
    from ? api<SavedQuote | SavedInvoice>(from) : null,
  ]);
  const lists = { doc, company, quotes, clients, stores };
  if (saved && id !== 'new') return { ...lists, id: saved.id, clientId: saved.client_id, data: saved.data };

  const job: Job = saved?.data ?? {
    work_order: '', date: '', store_name: '', store_address: '',
    currency: company.currency, tax_name: company.tax_name, tax_rate: company.tax_rate, parts: [], options: [],
  };
  // A new invoice for a chosen day (/invoices/new?date=2026-12-17) starts on that day
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today();
  const fresh = { ...job, date: day, work_order: copy ? '' : job.work_order };
  return {
    ...lists, id: null, clientId: saved?.client_id ?? null,
    data: doc === 'invoice'
      ? { tax_included: true, notes: '', ...fresh, number: '', service_date: '', quote_ids: !copy && quote ? [Number(quote)] : [] }
      : { kind: 'quotation', subject: '', ...fresh },
  };
}

function Content({ doc }: { doc: Doc }) {
  const { id } = useParams<{ id: string }>();
  const query = useSearchParams();
  const copy = query.get('copy');
  const quote = query.get('quote');
  const date = query.get('date');
  const page = `${doc}/${id}/${copy ?? ''}/${quote ?? ''}/${date ?? ''}`;
  const [loaded, setLoaded] = useState<{ page: string; data: Loaded } | null>(null);

  // Before painting, so saving a new one doesn't make the page flicker
  useLayoutEffect(() => {
    const saved = takeJustSaved(doc, id);
    if (saved) {
      setLoaded({ page, data: saved });
      return;
    }
    let current = true;
    load(doc, id, copy, quote, date).then((data) => { if (current) setLoaded({ page, data }); }).catch(sayError);
    return () => { current = false; };
  }, [doc, id, copy, quote, date, page]);

  if (loaded?.page !== page) return <><PageHeader title={doc === 'invoice' ? 'Invoice' : 'Quotation'} /><Skeleton /></>;
  return <QuoteForm key={page} loaded={loaded.data} />;
}

/** The page of one quotation or invoice. */
export function DocPage({ doc }: { doc: Doc }) {
  return <Suspense><Content doc={doc} /></Suspense>;
}
