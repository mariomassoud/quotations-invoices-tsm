import { api } from './api';
import type { Client, Store } from './types';

export interface SyncStatus {
  configured: boolean;
  minutes: number;
  finished_at: string | null;
  problem: string | null;
}

export interface ImportResult {
  storesAdded: number;
  storesUpdated: number;
  clientsAdded: number;
}

export const summary = (result: ImportResult) =>
  `Stores: ${result.storesAdded} added, ${result.storesUpdated} updated. New clients: ${result.clientsAdded}.`;

/** Copies the latest stores and clients from the other system, if it is connected, and loads them. */
export async function refreshStores(): Promise<{ stores: Store[]; clients: Client[]; message: string }> {
  const { configured } = await api<SyncStatus>('/stores/sync');
  const result = configured ? await api<ImportResult>('/stores/sync', 'POST') : null;
  const [stores, clients] = await Promise.all([api<Store[]>('/stores'), api<Client[]>('/clients')]);
  return {
    stores,
    clients,
    message: result ? `Up to date. ${summary(result)}` : 'List reloaded. To bring in stores from your system, run npm run connect first.',
  };
}
