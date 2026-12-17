'use client';

import { type ClipboardEvent, type KeyboardEvent, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import type { StoreChoice } from '@/components/StoreSearch';
import { readAddress, writeAddress } from '@/lib/address';
import { calculateCell, pasteCells } from '@/lib/cells';
import type { Client, Company, Item, Option, Part } from '@/lib/types';

type Keyed<T> = T & { key: number };
type SheetPart = Keyed<Omit<Part, 'items'> & { items: Keyed<Item>[] }>;
type TextField = 'number' | 'date' | 'work_order' | 'service_date' | 'store_name' | 'store_address' | 'notes';
type Fields = Record<TextField, string>;

interface Props {
  fields: Fields;
  parts: SheetPart[];
  options: Keyed<Option>[];
  clientId: number | null;
  clients: Client[];
  stores: StoreChoice[];
  company: Company;
  taxIncluded: boolean | null; // null when there is a tax rate, which prints on its own row
  tax: [name: string, amount: string] | null;
  total: string;
  amountOf: (partKey: number, itemKey: number) => string;
  optionAmount: (n: number) => string;
  onFields: (changes: Partial<Fields>) => void;
  onClient: (id: number | null) => void;
  onEditClient: () => void;
  onStore: (store: StoreChoice) => void;
  onPart: (key: number, changes: Partial<SheetPart>) => void;
  onRemovePart: (key: number) => void;
  onAddPart: () => void;
  onOptions: (options: Option[]) => void;
  onTaxIncluded: (on: boolean) => void;
  newItem: (item: Item) => Keyed<Item>;
}

const EMPTY: Item = { description: '', quantity: '', price: '' };
const COLUMNS = ['description', 'quantity', 'price'] as const;
const DISCOUNT: Option = { label: 'Discount', sign: '-', kind: 'amount', value: '' };
const oneLine = (address: string) => address.replace(/\n/g, ', ');
const bare = (amount: string) => amount.replace(/[^\d.,-]/g, '');

/** The invoice as it prints, where every cell can be typed in. It edits the same data as the form. */
export function InvoiceSheet(props: Props) {
  const { fields, parts, options, clients, stores, company, onFields, onPart, onOptions } = props;
  const sheet = useRef<HTMLDivElement>(null);
  const client = clients.find((c) => c.id === props.clientId);
  const [logo, setLogo] = useState(true);

  const field = (name: TextField) => ({
    name, value: fields[name], onChange: (e: { target: { value: string } }) => onFields({ [name]: e.target.value }),
  });

  // Second and third row of the service location. What is typed stays as it is until it changes from outside.
  const rows = (address: string) => {
    const { street, unit, city, state, zip } = readAddress(address);
    return { address, street: [street, unit].filter(Boolean).join(', '), place: writeAddress({ street: '', unit: '', city, state, zip }) };
  };
  const [place, setPlace] = useState(() => rows(fields.store_address));
  if (place.address !== fields.store_address) setPlace(rows(fields.store_address));
  const changePlace = (changes: { street?: string; place?: string }) => {
    const next = { ...place, ...changes };
    const address = [next.street, next.place].map((row) => row.trim()).filter(Boolean).join('\n');
    setPlace({ ...next, address });
    onFields({ store_address: address });
  };
  const chooseStore = (value: string) => {
    const store = stores.find((s) => `${s.name} | ${oneLine(s.address)}` === value);
    if (store) props.onStore(store);
    else onFields({ store_name: value });
  };

  // Moving around with the keyboard, like in Excel
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const cell = event.target as HTMLInputElement;
    if (!cell.dataset?.col || event.ctrlKey || event.metaKey || event.altKey) return;
    const { col } = cell.dataset;
    const go = (selector: string, by: number) => {
      const all = [...sheet.current!.querySelectorAll<HTMLInputElement>(selector)];
      const next = all[all.indexOf(cell) + by];
      next?.focus();
      next?.select?.();
      return Boolean(next);
    };
    const add = cell.closest<HTMLElement>('[data-part]')?.dataset.part;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      go(`[data-col="${col}"]`, event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const last = add && cell.closest('.s-row')?.nextElementSibling?.matches('.s-row') !== true;
      const part = last ? parts.find((one) => String(one.key) === add) : undefined;
      if (part) {
        onPart(part.key, { items: [...part.items, props.newItem(EMPTY)] });
        setTimeout(() => go(`[data-col="${col}"]`, 1)); // once the new row is there
      } else go(`[data-col="${col}"]`, 1);
    } else if (event.key === 'ArrowRight' && cell.selectionStart === cell.value.length) {
      if (go('[data-col]', 1)) event.preventDefault();
    } else if (event.key === 'ArrowLeft' && cell.selectionEnd === 0) {
      if (go('[data-col]', -1)) event.preventDefault();
    }
  };

  // With no discount yet, an empty discount row waits at the bottom of the table
  const shownOptions: Option[] = options.length ? options : [DISCOUNT];
  const setOption = (n: number, changes: Partial<Option>) =>
    onOptions(shownOptions.map((option, at) => (at === n ? { ...option, ...changes } : option)));
  let rowNumber = 0;

  return (
    <div className="sheet-frame">
      <div className="sheet" ref={sheet} onKeyDown={keys}>
        <div className="s-top">
          <div className="s-company">
            <strong>{company.name}</strong>
            <span>{company.address}</span>
            {company.invoice_phone && <span>Phone: {company.invoice_phone}</span>}
            {company.invoice_email && <em>{company.invoice_email}</em>}
          </div>
          <div className="s-title">
            {logo && <img src="/api/company/logo" alt="" onError={() => setLogo(false)} />}
            <b>INVOICE</b>
          </div>
        </div>

        <div className="s-head">
          <div className="s-who">
            <div className="s-bar">BILL TO <button type="button" onClick={props.onEditClient}>{client ? 'Edit client' : 'New client'}</button></div>
            <select aria-label="Client" name="client_id" value={props.clientId ?? ''} onChange={(e) => props.onClient(Number(e.target.value) || null)}>
              <option value="">Choose a client</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <p>{client?.address || (client ? 'No address saved. Choose Edit client.' : ' ')}</p>
            <div className="s-bar">SERVICE LOCATION</div>
            <input name="store_name" aria-label="Store name" list="sheet-stores" value={fields.store_name} maxLength={200}
              placeholder="Store name (type to find a saved store)" onChange={(e) => chooseStore(e.target.value)} />
            <input aria-label="Street address" data-place="street" value={place.street} maxLength={240} placeholder="Street address"
              onChange={(e) => changePlace({ street: e.target.value })} />
            <div className="s-place">
              <input aria-label="City, state and ZIP" data-place="place" value={place.place} maxLength={120} placeholder="City, TX 76031"
                onChange={(e) => changePlace({ place: e.target.value })} />
              <span>US</span>
            </div>
          </div>
          <div className="s-numbers">
            <label><span>INVOICE #</span><input {...field('number')} maxLength={40} /></label>
            <label><span>DATE</span><input {...field('date')} type="date" /></label>
            <label><span>Workorder#</span><input {...field('work_order')} maxLength={60} /></label>
          </div>
        </div>

        <div className="s-table">
          <div className="s-row s-bar"><i /><span>Date</span><span>DESCRIPTION</span><span>QTY</span><span>UNIT PRICE</span><span>AMOUNT</span></div>
          {parts.map((part, p) => (
            <div key={part.key} data-part={part.key}>
              <div className="s-text">
                <i />
                <div>{p === 0 && <input {...field('service_date')} type="date" aria-label="Service date" className={fields.service_date ? undefined : 'blank'} />}</div>
                <div>
                  {(parts.length > 1 || part.title) && (
                    <div className="s-part">
                      <input className="strong" aria-label="Part title" value={part.title} maxLength={80} placeholder="Part title, such as Additional"
                        onChange={(e) => onPart(part.key, { title: e.target.value })} />
                      {parts.length > 1 && <button type="button" onClick={() => props.onRemovePart(part.key)}>Remove part</button>}
                    </div>
                  )}
                  <textarea aria-label="What the team found" value={part.findings} maxLength={8000} rows={2} placeholder="What the team found"
                    onChange={(e) => onPart(part.key, { findings: e.target.value })} />
                  <textarea className="strong" aria-label="Note" value={part.note} maxLength={8000} rows={1} placeholder="NOTE (optional)"
                    onChange={(e) => onPart(part.key, { note: e.target.value })} />
                  <b>SCOPE OF WORK:</b>
                  <textarea aria-label="Scope of work" value={part.scope} maxLength={8000} rows={2} placeholder="What the team will do or did"
                    onChange={(e) => onPart(part.key, { scope: e.target.value })} />
                  <b>BREAKDOWN</b>
                </div>
                <div />
              </div>
              {part.items.map((item, n) => {
                const paste = (event: ClipboardEvent<HTMLInputElement>, column: number) => {
                  const items = pasteCells(event.clipboardData.getData('text/plain'), part.items, n, column);
                  if (!items) return; // a single value goes into the cell as usual
                  event.preventDefault();
                  onPart(part.key, { items: items.map((one) => ('key' in one ? one as Keyed<Item> : props.newItem(one))) });
                };
                rowNumber += 1;
                return (
                  <div className="s-row" key={item.key}>
                    <i>{rowNumber}</i>
                    <span />
                    {COLUMNS.map((name, column) => (
                      <input key={name} data-col={name} value={item[name]} maxLength={name === 'description' ? 300 : 60}
                        list={name === 'description' ? 'line-names' : undefined} inputMode={name === 'description' ? undefined : 'decimal'}
                        aria-label={{ description: 'Description', quantity: 'Quantity', price: 'Unit price' }[name]}
                        placeholder={name === 'quantity' && item.price ? '1' : undefined}
                        onPaste={(event) => paste(event, column)}
                        onBlur={(event) => {
                          const worked = name === 'description' ? null : calculateCell(event.target.value);
                          if (worked !== null) onPart(part.key, { items: part.items.map((one) => (one.key === item.key ? { ...one, [name]: worked } : one)) });
                        }}
                        onChange={(event) => onPart(part.key, {
                          items: part.items.map((one) => (one.key === item.key ? { ...one, [name]: event.target.value } : one)),
                        })} />
                    ))}
                    <output>{bare(props.amountOf(part.key, item.key))}</output>
                    <button type="button" className="s-remove" aria-label="Remove row" title="Remove row"
                      onClick={() => onPart(part.key, { items: part.items.filter((one) => one.key !== item.key) })}><Icon name="close" size={14} /></button>
                  </div>
                );
              })}
            </div>
          ))}
          {shownOptions.map((option, n) => (
            <div className={options.length ? 's-row' : 's-row waiting'} key={n}>
              <i />
              <span />
              <input data-col="description" aria-label="Discount name" value={option.label} maxLength={200} placeholder="Discount"
                onChange={(e) => setOption(n, { label: e.target.value })} />
              <select aria-label="Percent or amount" value={option.kind} onChange={(e) => setOption(n, { kind: e.target.value as Option['kind'] })}>
                <option value="amount">$</option><option value="percent">%</option>
              </select>
              <input data-col="price" aria-label="Discount value" value={option.value} inputMode="decimal" maxLength={60} placeholder="0.00"
                onBlur={(e) => {
                  const worked = calculateCell(e.target.value);
                  if (worked !== null) setOption(n, { value: worked });
                }}
                onChange={(e) => setOption(n, { value: e.target.value })} />
              <output>{option.value && `${option.sign === '-' ? '-' : ''}${bare(props.optionAmount(n)).replace('-', '')}`}</output>
              {options.length > 0 && (
                <button type="button" className="s-remove" aria-label="Remove discount" title="Remove row"
                  onClick={() => onOptions(options.filter((_, at) => at !== n))}><Icon name="close" size={14} /></button>
              )}
            </div>
          ))}
          {props.tax && <div className="s-row"><i /><span /><span className="s-plain">{props.tax[0]}</span><span /><span /><output>{bare(props.tax[1])}</output></div>}
        </div>

        <div className="s-add">
          <button type="button" onClick={() => {
            const part = parts[parts.length - 1];
            onPart(part.key, { items: [...part.items, props.newItem(EMPTY)] });
          }}><Icon name="plus" size={14} />Row</button>
          <button type="button" onClick={() => onOptions([...shownOptions, DISCOUNT])}><Icon name="plus" size={14} />Discount</button>
          <button type="button" onClick={props.onAddPart}><Icon name="plus" size={14} />Additional part</button>
          <p>Paste rows straight from Excel. Enter and the arrow keys move between cells.</p>
        </div>

        <label className="s-notes">NOTES
          <textarea {...field('notes')} rows={2} maxLength={2000} placeholder="Anything else to print under the table (optional)" />
        </label>

        <div className="s-end">
          <em>Thank you for your business!</em>
          <div>
            <div className="s-total"><span>TOTAL</span><span>{props.total}</span></div>
            {props.taxIncluded !== null && (
              <label className={props.taxIncluded ? undefined : 'off'}>
                <input type="checkbox" checked={props.taxIncluded} onChange={(e) => props.onTaxIncluded(e.target.checked)} />Sales Taxes included
              </label>
            )}
          </div>
        </div>
        <p className="s-contact">If you have any questions about this invoice, please contact<b>{company.invoice_contact}</b></p>
      </div>
      <datalist id="sheet-stores">{stores.map((s) => <option key={s.key} value={`${s.name} | ${oneLine(s.address)}`} />)}</datalist>
    </div>
  );
}
