'use client';

import { useRouter } from 'next/navigation';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { AddressFields } from '@/components/AddressFields';
import { KindBadge } from '@/components/Badge';
import { ClientDialog } from '@/components/ClientDialog';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/PageHeader';
import { PasteJob } from '@/components/PasteJob';
import { Section } from '@/components/Section';
import { StoreDialog } from '@/components/StoreDialog';
import { type StoreChoice, StoreSearch } from '@/components/StoreSearch';
import { api, money, okToLeave, say, sayError, unsaved } from '@/lib/api';
import { ask } from '@/lib/ask';
import { type ParsedJob, nextAdditional } from '@/lib/parseJob';
import { refreshStores } from '@/lib/refreshStores';
import type { Client, Item, Option, Part, Quote, QuoteSummary, SavedQuote, Store, Totals } from '@/lib/types';
import { useUnsavedWarning } from '@/lib/useUnsavedWarning';

export interface Loaded {
  id: number | null;
  clientId: number | null;
  quote: Quote;
  quotes: QuoteSummary[];
  clients: Client[];
  stores: Store[];
}

// After the first save the address changes from /quotes/new to /quotes/5. This hands
// the form over to the new page, so it doesn't have to load again.
let justSaved: Loaded | null = null;
export function takeJustSaved(id: string): Loaded | null {
  const ready = justSaved && String(justSaved.id) === id ? justSaved : null;
  justSaved = null;
  return ready;
}

// Rows get a key, so typing stays in the right row when others are added or removed.
type Keyed<T> = T & { key: number };
type KeyedPart = Keyed<Omit<Part, 'items'> & { items: Keyed<Item>[] }>;
interface Form extends Omit<Quote, 'parts' | 'options'> {
  client_id: number | null;
  parts: KeyedPart[];
  options: Keyed<Option>[];
}

let lastKey = 0;
const keyed = <T,>(row: T): Keyed<T> => ({ ...row, key: (lastKey += 1) });
const blankItem = () => keyed<Item>({ description: '', quantity: '', price: '' });
const blankOption = () => keyed<Option>({ label: '', sign: '-', kind: 'percent', value: '' });
const keyedPart = (part: Part): KeyedPart =>
  keyed({ ...part, items: part.items.length ? part.items.map(keyed) : [blankItem()] });
const blankPart = (title: string) => keyedPart({ title, findings: '', note: '', scope: '', items: [] });

function toForm(quote: Quote, clientId: number | null): Form {
  return {
    ...quote,
    client_id: clientId,
    parts: quote.parts.length ? quote.parts.map(keyedPart) : [blankPart('')],
    options: quote.options.map(keyed),
  };
}

const LINE_NAMES = ['Incurred', 'Tech 1 repair EMG', 'Tech 2 repair EMG', 'Snake fee COOWNED', 'Cleaning materials',
  'Wax ring', 'Sealant', 'Leak Test Fee COOWNED', 'MISC', 'Trip repair', 'Tech 1 repair EMG/OT',
  'Tech 2 repair EMG/OT', 'R-410 A Refrigeration', 'Soldering / Torch fee COOWNED'];

/** The back end leaves out blank rows, so amounts only belong to rows that are used. */
const used = (name: string, value: string) => Boolean(name.trim()) || Number(value.replace(/[$,\s]/g, '')) !== 0;

export function QuoteForm({ loaded }: { loaded: Loaded }) {
  const router = useRouter();
  const { id, quotes } = loaded;
  const [form, setForm] = useState(() => toForm(loaded.quote, loaded.clientId));
  const [clients, setClients] = useState(loaded.clients);
  const [stores, setStores] = useState(loaded.stores);
  const [totals, setTotals] = useState<{ form: Form; data: Totals } | null>(null);
  const [problem, setProblem] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | 'new' | null>(null);
  const [changed, setChanged] = useState(false);
  const [newPart, setNewPart] = useState<number | null>(null); // scrolls to a part that was just added
  const [newStore, setNewStore] = useState<string | null>(null); // the name to start with
  useUnsavedWarning();

  const change = (changes: Partial<Form>) => {
    unsaved.now = true;
    setChanged(true);
    setForm((old) => ({ ...old, ...changes }));
  };
  const changePart = (key: number, changes: Partial<KeyedPart>) =>
    change({ parts: form.parts.map((part) => (part.key === key ? { ...part, ...changes } : part)) });

  // Live totals, worked out by the back end a moment after you stop typing
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api<Totals>('/quotes/calculate', 'POST', form)
        .then((data) => { if (current) { setTotals({ form, data }); setProblem(''); } })
        .catch((error: Error) => { if (current) { setTotals(null); setProblem(error.message); } });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [form]);

  useEffect(() => {
    if (newPart === null) return;
    document.getElementById(`part-${newPart}`)?.scrollIntoView({ block: 'start' });
    setNewPart(null);
  }, [newPart]);

  const amount = (value: string) => money(value, form.currency);

  /** The amount for one breakdown line, matched to the rows the totals were worked out from. */
  const lineAmount = (partKey: number, itemKey: number): string => {
    const p = totals ? totals.form.parts.findIndex((part) => part.key === partKey) : -1;
    if (!totals || p < 0) return '';
    const rows = totals.form.parts[p].items.filter((item) => used(item.description, item.price));
    const n = rows.findIndex((item) => item.key === itemKey);
    return n < 0 ? '' : amount(totals.data.parts[p].lines[n]);
  };

  const summary = useMemo(() => {
    if (!totals) return [];
    const { form: from, data } = totals;
    const show = (value: string) => money(value, from.currency);
    const several = from.parts.length > 1;
    const taxed = used('', from.tax_rate);
    const options = from.options.filter((option) => used(option.label, option.value));
    const lines: [string, string, number?][] = several
      ? from.parts.map((part, p) => [part.title.trim() || `Part ${p + 1}`, show(data.parts[p].total), part.key])
      : [];
    if (options.length || taxed) lines.push(['Subtotal', show(data.subtotal)]);
    options.forEach((option, n) => lines.push([
      option.label.trim() || 'Unnamed option', `${option.sign === '-' ? '−' : '+'} ${show(data.options[n])}`]));
    if (taxed) lines.push([`${from.tax_name.trim() || 'Tax'} (${from.tax_rate.trim()}%)`, show(data.tax)]);
    lines.push([several ? 'Grand total' : 'Total', show(data.total)]);
    return lines;
  }, [totals]);

  const client = clients.find((c) => c.id === form.client_id);
  // Saved stores, plus any that were only typed on earlier quotations
  const storeChoices = useMemo(() => {
    const choices: StoreChoice[] = stores.map((s) => ({ ...s, key: `store${s.id}` }));
    const same = (name: string, address: string) => `${name}\n${address}`.toLowerCase();
    const seen = new Set(choices.map((s) => same(s.name, s.address)));
    for (const q of quotes) {
      const key = same(q.store_name, q.store_address);
      if (!q.store_name || seen.has(key)) continue;
      seen.add(key);
      choices.push({
        key: `quote${q.id}`, number: '', name: q.store_name, address: q.store_address,
        client_ids: q.client_id ? [q.client_id] : [],
      });
    }
    return choices;
  }, [stores, quotes]);
  const lineNames = useMemo(
    () => [...new Set([...LINE_NAMES, ...quotes.flatMap((q) => q.lines)])].filter(Boolean), [quotes]);

  // Choosing a store fills in its address, and the client if the store has only one.
  const chooseStore = (store: Pick<StoreChoice, 'name' | 'address' | 'client_ids'>) => change({
    store_name: store.name,
    store_address: store.address,
    client_id: form.client_id ?? (store.client_ids.length === 1 ? store.client_ids[0] : null),
  });

  /** With more than one part, the first needs a title too. */
  const namedParts = (): KeyedPart[] => {
    const [first, ...others] = form.parts;
    return [first.title.trim() ? first : { ...first, title: 'Incurred' }, ...others];
  };

  /** Gets the latest stores and clients. What is typed in the form stays. */
  const refresh = async () => {
    setRefreshing(true);
    try {
      const latest = await refreshStores();
      setStores(latest.stores);
      setClients(latest.clients);
      say(latest.message);
    } catch (error) { sayError(error); }
    setRefreshing(false);
  };

  const addAdditional = () => {
    const parts = namedParts();
    const added = blankPart(nextAdditional(parts.map((part) => part.title)));
    change({ parts: [...parts, added] });
    setNewPart(added.key);
  };

  const hasJob = form.parts.some((part) => part.findings.trim() || part.note.trim() || part.scope.trim()
    || part.items.some((item) => used(item.description, item.price)));

  /** Puts a pasted job into the form, either in place of the current one or after it. */
  const fillFromText = (job: ParsedJob, replace: boolean) => {
    const parts = replace ? [] : namedParts();
    for (const part of job.parts) {
      const taken = parts.map((one) => one.title.trim().toLowerCase());
      const clash = parts.length > 0 && (!part.title || taken.includes(part.title.toLowerCase()));
      parts.push(keyedPart(clash ? { ...part, title: nextAdditional(taken) } : part));
    }
    const kept = replace && job.options.length ? [] : form.options;
    change({ parts, options: [...kept, ...job.options.map(keyed)] });
  };

  const removePart = async (key: number) => {
    const part = form.parts.find((one) => one.key === key);
    const empty = !part || !(part.findings.trim() || part.note.trim() || part.scope.trim()
      || part.items.some((item) => used(item.description, item.price)));
    if (!empty && !await ask({
      title: `Remove ${part.title.trim() || 'this part'}?`, text: 'Its text and breakdown are removed from the quotation.',
      action: 'Remove', danger: true,
    })) return;
    change({ parts: form.parts.filter((part) => part.key !== key) });
  };

  // Saving and PDFs ---------------------------------------------------------
  const save = async () => {
    const saved = await api<SavedQuote>(id ? `/quotes/${id}` : '/quotes', id ? 'PUT' : 'POST', form);
    unsaved.now = false;
    setChanged(false);
    return saved;
  };
  /** Moves a new quotation to its own address once it has been saved. */
  const settle = (saved: SavedQuote) => {
    if (id) return;
    justSaved = { id: saved.id, clientId: saved.client_id, quote: saved.data, quotes, clients, stores };
    router.replace(`/quotes/${saved.id}`, { scroll: false });
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); } catch (error) { sayError(error); }
    setBusy(false);
  };

  const saveOnly = () => run(async () => {
    settle(await save());
    say('Quotation saved.');
  });

  // Ctrl+S saves, like in Excel and Word
  const latestSave = useRef(saveOnly);
  latestSave.current = saveOnly;
  useEffect(() => {
    const keys = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      if (!document.querySelector('dialog[open]')) void latestSave.current();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);

  const makePdf = (download: boolean) => {
    // Open the tab straight away, or the browser treats it as a pop-up.
    const tab = download ? null : window.open('', '_blank');
    return run(async () => {
      try {
        const saved = await save(); // the PDF always matches what is on screen
        const address = `/api/quotes/${saved.id}/pdf`;
        if (!saved.missing && download) {
          const link = document.createElement('a');
          link.href = `${address}?download=1`;
          link.download = '';
          link.click();
        } else if (!saved.missing && tab) {
          tab.location.href = address;
        }
        settle(saved);
        if (saved.missing) throw new Error(`Saved, but the PDF needs one more thing. ${saved.missing}`);
        if (!download && !tab) throw new Error('Your browser blocked the new tab. Use Download PDF instead.');
      } catch (error) {
        tab?.close();
        throw error;
      }
    });
  };

  const duplicate = async () => {
    if (await okToLeave()) router.push(`/quotes/new?copy=${id}`);
  };
  const remove = async () => {
    if (!await ask({
      title: `Delete ${form.work_order.trim() || 'this quotation'}?`, text: "This can't be undone.", action: 'Delete', danger: true,
    })) return;
    void run(async () => {
      await api(`/quotes/${id}`, 'DELETE');
      unsaved.now = false;
      say('Quotation deleted.');
      router.push('/');
    });
  };

  const field = (name: 'work_order' | 'date' | 'subject' | 'store_name' | 'tax_name' | 'tax_rate') => ({
    name,
    value: form[name],
    onChange: (e: { target: { value: string } }) => change({ [name]: e.target.value }),
  });
  const kindName = form.kind === 'increase' ? 'increase' : 'quotation';
  const title = !id ? `New ${kindName}` : form.work_order.trim() || `${kindName[0].toUpperCase()}${kindName.slice(1)}`;
  const state = changed ? 'Not saved yet' : id ? 'Saved' : '';

  return (
    <>
      <PageHeader title={title} note={state && <span className="status">{state}</span>}>
        {id && <button type="button" className="danger" disabled={busy} onClick={remove}><Icon name="trash" />Delete</button>}
        {id && <button type="button" disabled={busy} onClick={duplicate}><Icon name="copy" />Duplicate</button>}
        <button type="button" disabled={busy} onClick={saveOnly}><Icon name="save" />Save</button>
        <button type="button" disabled={busy} onClick={() => makePdf(false)}><Icon name="file" />Open PDF</button>
        <button type="button" className="primary" disabled={busy} onClick={() => makePdf(true)}><Icon name="download" />Download PDF</button>
      </PageHeader>
      <form className="quote" autoComplete="off" noValidate onSubmit={(e) => e.preventDefault()}>
        <div className="cards">
          <PasteJob startOpen={!id} hasJob={hasJob} onFill={fillFromText} />

          <Section title="Work order">
            <div className="segments" role="radiogroup" aria-label="Type of document">
              {([['quotation', 'Quotation'], ['increase', 'INCREASE']] as const).map(([kind, name]) => (
                <label key={kind}>
                  <input type="radio" name="kind" value={kind} checked={form.kind === kind} onChange={() => change({ kind })} />
                  {name}
                </label>
              ))}
            </div>
            <div className="grid">
              <label>Work order number<input {...field('work_order')} maxLength={60} /></label>
              <label>Date<input {...field('date')} type="date" /></label>
              <label className="wide">Subject (optional)<input {...field('subject')} maxLength={200} /></label>
            </div>
          </Section>

          <Section title="Prepared for">
            <div className="pick">
              <label>Client
                <select name="client_id" value={form.client_id ?? ''}
                  onChange={(e) => change({ client_id: Number(e.target.value) || null })}>
                  <option value="">{clients.length ? 'Choose a client' : 'No clients yet'}</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              {client && <button type="button" onClick={() => setEditingClient(client)}><Icon name="pencil" />Edit client</button>}
              <button type="button" onClick={() => setEditingClient('new')}><Icon name="plus" />New client</button>
            </div>
            {client && (
              <p className="client-details">
                {[client.contact, client.address, client.email, client.phone].filter(Boolean).join('\n')
                  || 'No address or contact saved for this client. Choose Edit client to add them.'}
              </p>
            )}
          </Section>

          <Section title="Service location">
            <StoreSearch stores={storeChoices} clientId={form.client_id} onChoose={chooseStore} onNew={setNewStore}
              onRefresh={refresh} refreshing={refreshing} />
            <div className="grid store-details">
              <label className="wide">Store name<input {...field('store_name')} maxLength={200} /></label>
              <AddressFields value={form.store_address} onChange={(address) => change({ store_address: address })} />
            </div>
          </Section>

          {form.parts.map((part, p) => (
            <PartFields key={part.key} part={part} number={form.parts.length > 1 ? p + 1 : null}
              amountOf={(itemKey) => lineAmount(part.key, itemKey)}
              onChange={(changes) => changePart(part.key, changes)} onRemove={() => removePart(part.key)} />
          ))}
          <div className="more">
            <button type="button" id="add-part" onClick={addAdditional}><Icon name="plus" />Add an additional part</button>
            <p>Each part gets its own breakdown and total.</p>
          </div>

          <Section title="Discounts and charges" hint="Added to or taken off the breakdown total.">
            {form.options.map((option) => {
              const set = (changes: Partial<Option>) =>
                change({ options: form.options.map((o) => (o.key === option.key ? { ...o, ...changes } : o)) });
              return (
                <div className="option" key={option.key}>
                  <select className="sign" value={option.sign} aria-label="Add or take off"
                    onChange={(e) => set({ sign: e.target.value as Option['sign'] })}>
                    <option value="-">Take off</option><option value="+">Add on</option>
                  </select>
                  <input className="name" value={option.label} maxLength={200} aria-label="Option name"
                    placeholder="Name, such as Discount" onChange={(e) => set({ label: e.target.value })} />
                  <input className="number" value={option.value} inputMode="decimal" aria-label="Value" placeholder="0"
                    onChange={(e) => set({ value: e.target.value })} />
                  <select value={option.kind} aria-label="Percent or amount"
                    onChange={(e) => set({ kind: e.target.value as Option['kind'] })}>
                    <option value="percent">%</option><option value="amount">Amount</option>
                  </select>
                  <button type="button" className="icon" title="Remove" aria-label="Remove option"
                    onClick={() => change({ options: form.options.filter((o) => o.key !== option.key) })}><Icon name="trash" size={15} /></button>
                </div>
              );
            })}
            <button type="button" id="add-option"
              onClick={() => change({ options: [...form.options, blankOption()] })}><Icon name="plus" />Add a discount or charge</button>
          </Section>
        </div>

        <aside className="card summary">
          <h2>Live summary</h2>
          <dl>
            <dt>Type</dt><dd><KindBadge kind={form.kind} /></dd>
            <dt>Work order</dt><dd>{form.work_order.trim() || '--'}</dd>
            <dt>Client</dt><dd>{client?.name ?? '--'}</dd>
            <dt>Store</dt><dd>{form.store_name.trim() || '--'}</dd>
          </dl>
          {summary.length > 0 && (
            <dl className="totals">
              {summary.map(([name, value, part], n) => {
                const last = n === summary.length - 1 ? 'sum' : undefined;
                return [
                  <dt key={`name${n}`} className={last}>
                    {part === undefined ? name : <a href={`#part-${part}`}>{name}</a>}
                  </dt>,
                  <dd key={`value${n}`} className={last}>{value}</dd>,
                ];
              })}
            </dl>
          )}
          {problem && <p className="problem" role="alert">{problem}</p>}
          <div className="tax">
            <label>Tax name<input {...field('tax_name')} maxLength={40} /></label>
            <label>Rate %<input {...field('tax_rate')} inputMode="decimal" /></label>
          </div>
        </aside>

        <datalist id="line-names">{lineNames.map((name) => <option key={name} value={name} />)}</datalist>
        <datalist id="part-titles"><option value="Incurred" /><option value="Additional" /></datalist>
      </form>

      {newStore !== null && (
        <StoreDialog store={null} clients={clients} onClose={() => setNewStore(null)}
          start={{ name: newStore, client_ids: form.client_id ? [form.client_id] : [] }}
          onDone={(saved) => {
            if (saved) {
              setStores([...stores, saved]);
              chooseStore(saved);
            }
            setNewStore(null);
          }} />
      )}
      {editingClient && (
        <ClientDialog client={editingClient === 'new' ? null : editingClient} onClose={() => setEditingClient(null)}
          onSaved={(saved) => {
            setClients([...clients.filter((c) => c.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
            if (form.client_id !== saved.id) change({ client_id: saved.id });
            setEditingClient(null);
          }} />
      )}
    </>
  );
}

interface PartProps {
  part: KeyedPart;
  number: number | null; // null when the job has only one part
  amountOf: (itemKey: number) => string;
  onChange: (changes: Partial<KeyedPart>) => void;
  onRemove: () => void;
}

function PartFields({ part, number, amountOf, onChange, onRemove }: PartProps) {
  const field = (name: 'title' | 'findings' | 'note' | 'scope') => ({
    'data-p': name,
    value: part[name],
    maxLength: name === 'title' ? 80 : 8000,
    onChange: (e: { target: { value: string } }) => onChange({ [name]: e.target.value }),
  });
  const addLine = () => onChange({ items: [...part.items, blankItem()] });

  // Enter moves down the column like in a spreadsheet, and adds a line at the end
  const rows = useRef<HTMLDivElement>(null);
  const [goTo, setGoTo] = useState(-1);
  useEffect(() => {
    if (goTo < 0) return;
    rows.current?.querySelectorAll<HTMLInputElement>('.item .name')[goTo]?.focus();
    setGoTo(-1);
  }, [goTo]);
  const addAndGo = () => {
    setGoTo(part.items.length);
    addLine();
  };
  const down = (event: KeyboardEvent<HTMLInputElement>, row: number) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (row === part.items.length - 1) addAndGo();
    else rows.current?.querySelectorAll<HTMLInputElement>(`.item .${event.currentTarget.dataset.column}`)[row + 1]?.focus();
  };

  const name = part.title.trim() || (number ? `Part ${number}` : 'Job');
  return (
      <Section title={name} id={`part-${part.key}`}>
        <div className="grid">
          <label className="wide">Part title{number ? '' : ' (optional)'}
            <input {...field('title')} list="part-titles" placeholder="Incurred" />
          </label>
          <label className="wide">What the team found<textarea {...field('findings')} rows={3} /></label>
          <label className="wide">Note (optional)<textarea {...field('note')} rows={2} /></label>
          <label className="wide">Scope of work<textarea {...field('scope')} rows={3} /></label>
        </div>
        <h3>Breakdown</h3>
        <div className="items" ref={rows}>
          <div className="item-head" aria-hidden="true">
            <span>Description</span><span>Qty</span><span>Price</span><span>Amount</span><span />
          </div>
          {part.items.map((item, n) => {
            const set = (changes: Partial<Item>) =>
              onChange({ items: part.items.map((i) => (i.key === item.key ? { ...i, ...changes } : i)) });
            return (
              <div className="item" key={item.key}>
                <input className="name" value={item.description} list="line-names" maxLength={300} aria-label="Description"
                  onChange={(e) => set({ description: e.target.value })} />
                <input className="number quantity" data-column="quantity" value={item.quantity} inputMode="decimal"
                  aria-label="Quantity" onKeyDown={(e) => down(e, n)} onChange={(e) => set({ quantity: e.target.value })} />
                <input className="number price" data-column="price" value={item.price} inputMode="decimal"
                  aria-label="Price" onKeyDown={(e) => down(e, n)} onChange={(e) => set({ price: e.target.value })} />
                <output aria-label="Amount">{amountOf(item.key)}</output>
                <button type="button" className="icon" title="Remove" aria-label="Remove line"
                  onClick={() => onChange({ items: part.items.filter((i) => i.key !== item.key) })}><Icon name="trash" size={15} /></button>
              </div>
            );
          })}
        </div>
        <div className="part-buttons">
          <button type="button" className="add-line" onClick={addAndGo}><Icon name="plus" />Add line</button>
          <p>Leave Qty empty for a flat amount.</p>
          {number && <button type="button" className="danger" onClick={onRemove}>Remove this part</button>}
        </div>
      </Section>
  );
}
