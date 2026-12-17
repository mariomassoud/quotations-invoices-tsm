import type { QuoteSummary, Store } from './types';

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Groups of quotations that are copies of each other: same work order, type, client, store,
 * lines and totals. The newest comes first in each group.
 */
export function quoteCopies(quotes: QuoteSummary[]): QuoteSummary[][] {
  const groups = new Map<string, QuoteSummary[]>();
  for (const q of quotes) {
    if (!q.work_order.trim()) continue;
    const key = JSON.stringify([plain(q.work_order), q.kind, q.client_id, plain(q.store_name), plain(q.store_address),
      q.currency, q.total, q.parts.map((part) => [plain(part.title), part.total]), q.lines.map(plain)]);
    groups.set(key, [...(groups.get(key) ?? []), q]);
  }
  return [...groups.values()].filter((group) => group.length > 1)
    .map((group) => group.sort((a, b) => b.id - a.id));
}

/**
 * Stores added by hand that are already in the list, with the same name and address. Stores from
 * the other system are never suggested: they would come back with the next update.
 */
export function storeCopies(stores: Store[]): Store[] {
  const seen = new Set<string>();
  const copies: Store[] = [];
  for (const s of [...stores].sort((a, b) => Number(b.imported) - Number(a.imported) || a.id - b.id)) {
    if (!s.address.trim()) continue;
    const key = `${plain(s.name)}\n${plain(s.address)}`;
    if (seen.has(key) && !s.imported) copies.push(s);
    seen.add(key);
  }
  return copies;
}
