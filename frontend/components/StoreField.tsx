'use client';

import { type KeyboardEvent, useState } from 'react';

export interface StoreChoice {
  key: string;
  number: string;
  name: string;
  address: string;
  client_ids: number[];
}

interface Props {
  value: string;
  stores: StoreChoice[];
  clientId: number | null;
  onType: (name: string) => void;
  onChoose: (store: StoreChoice) => void;
}

const MOST = 8;

/** The store name, with matching saved stores underneath while you type. */
export function StoreField({ value, stores, clientId, onType, onChoose }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  // The chosen client's stores come first. If none match, look through all of them.
  const words = value.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = stores.filter((s) => {
    const all = `${s.name} ${s.number} ${s.address}`.toLowerCase();
    return words.every((word) => all.includes(word));
  });
  const own = clientId ? matches.filter((s) => s.client_ids.includes(clientId)) : [];
  const found = own.length ? own : matches;
  const shown = found.slice(0, MOST);
  const visible = open && shown.length > 0;

  const choose = (store: StoreChoice) => {
    onChoose(store);
    setOpen(false);
    setActive(-1);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Tab') setOpen(false);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((now) => Math.max(0, Math.min(shown.length - 1, now + step)));
    }
    if (event.key === 'Enter' && visible && shown[active]) {
      event.preventDefault();
      choose(shown[active]);
    }
  };

  return (
    <div className="wide store-field">
      <label>Store name
        <input name="store_name" value={value} maxLength={200} autoComplete="off" role="combobox"
          aria-expanded={visible} aria-controls="store-choices" aria-autocomplete="list"
          aria-activedescendant={visible && active >= 0 ? `store-choice-${active}` : undefined}
          placeholder={stores.length ? 'Type a name, number or city to find a store' : ''}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={keys}
          onChange={(e) => { onType(e.target.value); setOpen(true); setActive(-1); }} />
      </label>
      {visible && (
        <ul id="store-choices" role="listbox" aria-label="Saved stores">
          {shown.map((store, n) => (
            <li key={store.key} id={`store-choice-${n}`} role="option" aria-selected={n === active}
              onMouseDown={(e) => { e.preventDefault(); choose(store); }}>
              <span>{store.name}{store.number && <em>{store.number}</em>}</span>
              <small>{store.address.replace(/\n/g, ', ') || 'No address saved'}</small>
            </li>
          ))}
          {found.length > MOST && <li className="rest" role="presentation">{found.length - MOST} more. Keep typing to narrow it down.</li>}
        </ul>
      )}
    </div>
  );
}
