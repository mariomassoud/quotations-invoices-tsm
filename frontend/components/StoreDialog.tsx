'use client';

import { type FormEvent, useState } from 'react';
import { AddressFields } from '@/components/AddressFields';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { api, say } from '@/lib/api';
import { ask } from '@/lib/ask';
import type { Client, Store, StoreDetails } from '@/lib/types';

const EMPTY: StoreDetails = { number: '', name: '', address: '', phone: '', contact: '', client_ids: [] };

interface Props {
  store: Store | null; // null adds a new store
  start?: Partial<StoreDetails>; // what to fill in for a new store
  clients: Client[];
  onDone: (saved: Store | null) => void; // null when the store was deleted
  onClose: () => void;
}

export function StoreDialog({ store, start, clients, onDone, onClose }: Props) {
  const [form, setForm] = useState<StoreDetails>(store ?? { ...EMPTY, ...start });
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<Store | void>, done: string) => {
    setBusy(true);
    try {
      const saved = await action();
      say(done);
      onDone(saved ?? null);
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(() => api<Store>(store ? `/stores/${store.id}` : '/stores', store ? 'PUT' : 'POST', form), 'Store saved.');
  };
  const remove = async () => {
    if (!store || !await ask({
      title: `Delete ${store.name}?`, text: 'Quotations already made for it stay as they are.', action: 'Delete store', danger: true,
    })) return;
    void run(() => api(`/stores/${store.id}`, 'DELETE'), 'Store deleted.');
  };
  const field = (name: 'name' | 'number' | 'phone' | 'contact') => ({
    name,
    value: form[name],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });
  const toggle = (id: number) => setForm({
    ...form,
    client_ids: form.client_ids.includes(id) ? form.client_ids.filter((c) => c !== id) : [...form.client_ids, id],
  });

  return (
    <Dialog title={store ? `Edit ${store.name}` : 'New store'} onClose={onClose}
      subtitle="Search for it later by name, number or address.">
      {(leave) => (
      <form onSubmit={save} autoComplete="off" noValidate>
        <div className="grid">
          <label>Store name<input {...field('name')} maxLength={200} /></label>
          <label>Store number (optional)<input {...field('number')} maxLength={100} /></label>
          <AddressFields value={form.address} onChange={(address) => setForm({ ...form, address })} />
          <label>Phone<input {...field('phone')} maxLength={60} /></label>
          <label>Contact person<input {...field('contact')} maxLength={200} /></label>
        </div>
        {clients.length > 0 && (
          <fieldset className="choices wide">
            <legend>Clients that use this store</legend>
            {clients.map((client) => (
              <label key={client.id}>
                <input type="checkbox" checked={form.client_ids.includes(client.id)} onChange={() => toggle(client.id)} />
                {client.name}
              </label>
            ))}
          </fieldset>
        )}
        {store?.imported && <p className="hint below">This store was imported. Importing again replaces its name, number, address, phone and contact.</p>}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons">
          {store && (
            <button type="button" className="danger first" disabled={busy} onClick={remove}>
              <Icon name="trash" />Delete store
            </button>
          )}
          <button type="button" onClick={() => leave()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>Save store</button>
        </div>
      </form>
      )}
    </Dialog>
  );
}
