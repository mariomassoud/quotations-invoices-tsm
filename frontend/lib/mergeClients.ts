import { api, say } from './api';
import { ask } from './ask';
import type { Client } from './types';

/** Asks first, then makes two clients one. Returns null if the person said no. */
export async function mergeClients(keep: Client, other: Client): Promise<Client | null> {
  const sure = await ask({
    title: `Keep ${keep.name}?`,
    text: `Everything from ${other.name} moves to ${keep.name}, and ${other.name} is deleted. This can't be undone.`,
    action: 'Merge clients',
  });
  if (!sure) return null;
  const merged = await api<Client>(`/clients/${keep.id}/merge`, 'POST', { other: other.id });
  say(`Merged into ${merged.name}.`);
  return merged;
}
