'use client';

import { type FormEvent, useState } from 'react';
import { AddressFields } from '@/components/AddressFields';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { api, say } from '@/lib/api';
import { ask } from '@/lib/ask';
import { mergeClients } from '@/lib/mergeClients';
import type { Client, ClientDetails } from '@/lib/types';

const EMPTY: ClientDetails = {
  name: '', address: '', contact: '', email: '', phone: '', invoice_code: '', invoice_last: 0, other_names: [], domains: [],
};

interface Props {
  client: Client | null; // null adds a new client
  others?: Client[]; // offers merging with one of these
  onSaved: (client: Client) => void;
  onDeleted?: () => void;
  onClose: () => void;
}

export function ClientDialog({ client, others = [], onSaved, onDeleted, onClose }: Props) {
  const [form, setForm] = useState<ClientDetails>({ ...EMPTY, ...client });
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [same, setSame] = useState('');
  // Typed with commas; the back end makes the lists
  const [names, setNames] = useState((client?.other_names ?? []).join(', '));
  const [domains, setDomains] = useState((client?.domains ?? []).join(', '));

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const body = { ...form, other_names: names, domains };
      const saved = client
        ? await api<Client>(`/clients/${client.id}`, 'PUT', body)
        : await api<Client>('/clients', 'POST', body);
      say('Client saved.');
      onSaved(saved);
    });
  };

  const remove = async () => {
    if (!client || !await ask({
      title: `Delete ${client.name}?`, text: "This can't be undone.", action: 'Delete client', danger: true,
    })) return;
    void run(async () => {
      await api(`/clients/${client.id}`, 'DELETE');
      say('Client deleted.');
      onDeleted?.();
    });
  };

  const merge = () => {
    const other = others.find((c) => String(c.id) === same);
    if (!client || !other) return;
    void run(async () => {
      const merged = await mergeClients(client, other);
      if (merged) onSaved(merged);
      else setBusy(false);
    });
  };

  const field = (name: Exclude<keyof ClientDetails, 'other_names' | 'domains'>) => ({
    name,
    value: form[name] ?? '',
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });

  return (
    <Dialog title={client ? `Edit ${client.name}` : 'New client'} onClose={onClose}
      subtitle="Update the details used on quotations and invoices.">
      {(leave) => (
      <form onSubmit={save} autoComplete="off" noValidate>
        <div className="grid">
          <label className="wide">Client name<input {...field('name')} maxLength={200} /></label>
          <AddressFields value={form.address} onChange={(address) => setForm({ ...form, address })} />
          <label className="wide">Contact person<input {...field('contact')} maxLength={200} /></label>
          <label>Email<input {...field('email')} type="email" maxLength={200} /></label>
          <label>Phone<input {...field('phone')} maxLength={60} /></label>
          <label>Invoice code<input {...field('invoice_code')} maxLength={12} placeholder="TH for INV-TH-001" /></label>
          <label>Last number used outside this app<input {...field('invoice_last')} inputMode="numeric" maxLength={7} /></label>
          <label className="wide">Other names
            <input name="other_names" value={names} onChange={(e) => setNames(e.target.value)} maxLength={2000}
              placeholder="Siteworks Consulting, Siteworks" />
            <small>Names this client also goes by, separated by commas. Pasted work orders and Gmail recognize the client by any of them.</small>
          </label>
          <label className="wide">Email domains
            <input name="domains" value={domains} onChange={(e) => setDomains(e.target.value)} maxLength={2000}
              placeholder="siteworksconsulting.com" />
            <small>An email from anyone at these domains is from this client, also when it comes through a system such as facilit.fm.</small>
          </label>
        </div>
        {client && others.length > 1 && (
          <div className="pick same">
            <label>Same company as another client?
              <select name="same" value={same} onChange={(e) => setSame(e.target.value)}>
                <option value="">No</option>
                {others.filter((c) => c.id !== client.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <button type="button" disabled={busy || !same} onClick={merge}>Merge into this one</button>
          </div>
        )}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons">
          {client && onDeleted && (
            <button type="button" className="danger first" disabled={busy} onClick={remove}>
              <Icon name="trash" />Delete client
            </button>
          )}
          <button type="button" onClick={() => leave()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>Save client</button>
        </div>
      </form>
      )}
    </Dialog>
  );
}
