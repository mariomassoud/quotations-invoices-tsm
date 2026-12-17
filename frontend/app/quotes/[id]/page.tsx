'use client';

import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useLayoutEffect, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { Skeleton } from '@/components/Skeleton';
import { type Loaded, QuoteForm, takeJustSaved } from '@/components/QuoteForm';
import { api, sayError } from '@/lib/api';
import type { Client, Company, QuoteSummary, SavedQuote, Store } from '@/lib/types';

function today(): string {
  const day = new Date();
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

/** Opens a saved quotation, a blank one (/quotes/new) or a copy (/quotes/new?copy=5). */
async function load(id: string, copy: string | null): Promise<Loaded> {
  const from = id === 'new' ? copy : id;
  const [quotes, clients, stores, company, saved] = await Promise.all([
    api<QuoteSummary[]>('/quotes'), api<Client[]>('/clients'), api<Store[]>('/stores'), api<Company>('/company'),
    from ? api<SavedQuote>(`/quotes/${from}`) : null,
  ]);
  if (saved && id !== 'new') return { id: saved.id, clientId: saved.client_id, quote: saved.data, quotes, clients, stores };
  if (saved) {
    return {
      id: null, clientId: saved.client_id, quotes, clients, stores,
      quote: { ...saved.data, work_order: '', date: today() },
    };
  }
  return {
    id: null, clientId: null, quotes, clients, stores,
    quote: {
      kind: 'quotation', work_order: '', date: today(), subject: '', store_name: '', store_address: '',
      currency: company.currency, tax_name: company.tax_name, tax_rate: company.tax_rate, parts: [], options: [],
    },
  };
}

function QuotePage() {
  const { id } = useParams<{ id: string }>();
  const copy = useSearchParams().get('copy');
  const page = `${id}/${copy ?? ''}`;
  const [loaded, setLoaded] = useState<{ page: string; data: Loaded } | null>(null);

  // Before painting, so saving a new quotation doesn't make the page flicker
  useLayoutEffect(() => {
    const saved = takeJustSaved(id);
    if (saved) {
      setLoaded({ page, data: saved });
      return;
    }
    let current = true;
    load(id, copy).then((data) => { if (current) setLoaded({ page, data }); }).catch(sayError);
    return () => { current = false; };
  }, [id, copy, page]);

  if (loaded?.page !== page) return <><PageHeader title="Quotation" /><Skeleton /></>;
  return <QuoteForm key={page} loaded={loaded.data} />;
}

export default function Page() {
  return <Suspense><QuotePage /></Suspense>;
}
