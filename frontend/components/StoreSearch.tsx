'use client';

import { type KeyboardEvent, type MouseEvent, useState } from 'react';
import { Icon } from '@/components/Icon';

export interface StoreChoice {
  key: string;
  number: string;
  name: string;
  address: string;
  client_ids: number[];
}

interface Props {
  stores: StoreChoice[];
  clientId: number | null;
  onChoose: (store: StoreChoice) => void;
  onNew: (name: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
}

const MOST = 8;

/** Finds a saved store, or offers to add a new one. */
export function StoreSearch({ stores, clientId, onChoose, onNew, onRefresh, refreshing }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = stores.filter((s) => {
    const all = `${s.name} ${s.number} ${s.address}`.toLowerCase();
    return words.every((word) => all.includes(word));
  });
  // The chosen client's stores come first; the others follow once you type something
  const isOwn = (s: StoreChoice) => clientId !== null && s.client_ids.includes(clientId);
  const own = matches.filter(isOwn);
  const found = !words.length && own.length ? own : [...own, ...matches.filter((s) => !isOwn(s))];
  const shown = found.slice(0, MOST);
  // The last row always adds a new store
  const rows = shown.length + 1;

  const finish = () => {
    setQuery('');
    setOpen(false);
    setActive(-1);
  };
  const pick = (n: number) => {
    const name = query.trim();
    finish();
    if (n < shown.length) onChoose(shown[n]);
    else onNew(name);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setOpen(false);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActive((now) => Math.max(0, Math.min(rows - 1, now + (event.key === 'ArrowDown' ? 1 : -1))));
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (open && active >= 0) pick(active);
      else if (open && words.length && shown.length === 1) pick(0);
    }
  };
  const row = (n: number) => ({
    id: `store-choice-${n}`,
    role: 'option',
    'aria-selected': n === active,
    onMouseDown: (event: MouseEvent) => {
      event.preventDefault(); // keeps the box focused until the choice is made
      pick(n);
    },
  });

  return (
    <div className="pick store-search">
      <label>Find a store
        <input type="search" value={query} autoComplete="off" role="combobox" aria-expanded={open}
          aria-controls="store-choices" aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `store-choice-${active}` : undefined}
          placeholder="Search by name, number, street, city or ZIP"
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={keys}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(-1); }} />
      </label>
      <div className="store-buttons">
        <button type="button" disabled={refreshing} aria-busy={refreshing} onClick={onRefresh}><Icon name="refresh" />{refreshing ? 'Refreshing…' : 'Refresh stores'}</button>
        <button type="button" onClick={() => onNew('')}><Icon name="plus" />New store</button>
      </div>
      {open && (
        <ul id="store-choices" role="listbox" aria-label="Stores">
          {!shown.length && (
            <li className="rest" role="presentation">{stores.length ? 'No saved store matches that.' : 'No stores saved yet.'}</li>
          )}
          {shown.map((store, n) => (
            <li key={store.key} {...row(n)}>
              <span>{store.name}{store.number && <em>{store.number}</em>}</span>
              <small>{store.address.replace(/\n/g, ', ') || 'No address saved'}</small>
            </li>
          ))}
          {found.length > MOST && (
            <li className="rest" role="presentation">{found.length - MOST} more. Keep typing to narrow it down.</li>
          )}
          <li className="new" {...row(shown.length)}>{query.trim() ? `Add "${query.trim()}" as a new store` : 'Add a new store'}</li>
        </ul>
      )}
    </div>
  );
}
