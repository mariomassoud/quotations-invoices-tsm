import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, Query } from './database.service';
import { Store, asRows, cleanStore, idList, text } from './quote';
import { nameKey } from './names';
import { fromTsm } from './tsm';

const LIST = `
  SELECT s.id, s.number, s.name, s.address, s.phone, s.contact, s.source_id IS NOT NULL AS imported,
    COALESCE((SELECT jsonb_agg(l.client_id ORDER BY l.client_id) FROM store_clients l WHERE l.store_id = s.id), '[]') AS client_ids
  FROM stores s`;

const MOST_ROWS = 100_000;

export interface ImportResult {
  storesAdded: number;
  storesUpdated: number;
  clientsAdded: number;
}

@Injectable()
export class StoresService {
  constructor(private readonly db: DatabaseService) {}

  list(): Promise<Store[]> {
    return this.db.query<Store>(`${LIST} ORDER BY lower(s.name), lower(s.number), s.id`);
  }

  async save(id: number | null, body: unknown): Promise<Store> {
    const store = cleanStore(body);
    const values = [store.number, store.name, store.address, store.phone, store.contact];
    return this.db.transaction(async (query) => {
      const [saved] = id === null
        ? await query<{ id: number }>(
          'INSERT INTO stores (number, name, address, phone, contact) VALUES ($1, $2, $3, $4, $5) RETURNING id', values)
        : await query<{ id: number }>(
          'UPDATE stores SET number = $1, name = $2, address = $3, phone = $4, contact = $5 WHERE id = $6 RETURNING id',
          [...values, id]);
      if (!saved) throw new NotFoundException('That store no longer exists.');
      await query('DELETE FROM store_clients WHERE store_id = $1', [saved.id]);
      await query(
        `INSERT INTO store_clients (store_id, client_id)
         SELECT $1::int, c.id FROM clients c
         WHERE c.id IN (SELECT value::int FROM jsonb_array_elements_text($2::jsonb))`,
        [saved.id, JSON.stringify(store.client_ids)]);
      const [row] = await query<Store>(`${LIST} WHERE s.id = $1`, [saved.id]);
      return row;
    });
  }

  async remove(id: number) {
    await this.db.query('DELETE FROM stores WHERE id = $1', [id]);
  }

  async removeMany(body: unknown) {
    await this.db.query('DELETE FROM stores WHERE id = ANY($1::int[])', [idList(body)]);
  }

  /**
   * Adds or updates stores and clients from another system. Records are matched by that
   * system's id, so importing again updates them instead of adding them twice.
   */
  async importFromTsm(rows: unknown): Promise<ImportResult> {
    const { clients, stores } = fromTsm(asRows(rows, MOST_ROWS));
    const result: ImportResult = { storesAdded: 0, storesUpdated: 0, clientsAdded: 0 };
    await this.db.transaction(async (query) => {
      const ensureClient = await this.clientImporter(query, result);
      for (const row of clients) await ensureClient(row);

      const known = await query<{ id: number; source_id: string | null; number: string }>(
        'SELECT id, source_id, number FROM stores');
      const bySource = new Map(known.filter((s) => s.source_id).map((s) => [s.source_id, s.id]));
      const byNumber = new Map(known.filter((s) => !s.source_id && s.number).map((s) => [s.number.toLowerCase(), s.id]));

      for (const row of stores) {
        const source = text(row.source_id, 100);
        if (!source || !text(row.name, 200)) continue;
        const store = cleanStore(row);
        const existing = bySource.get(source) ?? byNumber.get(store.number.toLowerCase());
        const values = [source, store.number, store.name, store.address, store.phone, store.contact];
        const [saved] = existing === undefined
          ? await query<{ id: number }>(
            `INSERT INTO stores (source_id, number, name, address, phone, contact)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, values)
          : await query<{ id: number }>(
            `UPDATE stores SET source_id = $1, number = $2, name = $3, address = $4, phone = $5, contact = $6
             WHERE id = $7 RETURNING id`, [...values, existing]);
        if (existing === undefined) result.storesAdded += 1;
        else result.storesUpdated += 1;
        bySource.set(source, saved.id);
        byNumber.delete(store.number.toLowerCase());

        for (const client of asRows(row.clients, 500)) {
          const clientId = await ensureClient(client);
          if (clientId !== null) {
            await query('INSERT INTO store_clients (store_id, client_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
              [saved.id, clientId]);
          }
        }
      }
    });
    return result;
  }

  /** Finds a client by the other system's id or by name, fills in blanks, or adds the client. */
  private async clientImporter(query: Query, result: ImportResult) {
    const known = await query<{ id: number; source_id: string | null; source_name: string | null; name: string }>(
      'SELECT id, source_id, source_name, name FROM clients ORDER BY id DESC');
    const aliases = await query<{ client_id: number; source_id: string | null; name_key: string }>(
      'SELECT client_id, source_id, name_key FROM client_aliases');
    const bySource = new Map<string, number>();
    const byName = new Map<string, number>();
    for (const alias of aliases) {
      if (alias.source_id) bySource.set(alias.source_id, alias.client_id);
      byName.set(alias.name_key, alias.client_id);
    }
    for (const client of known) {
      if (client.source_id) bySource.set(client.source_id, client.id);
      byName.set(nameKey(client.name), client.id);
    }
    const renamed = new Map(known.filter((client) => client.source_id).map((client) => [client.source_id, client.source_name]));
    const linked = new Set(known.filter((client) => client.source_id).map((client) => client.id));
    const finished = new Set<string>();

    return async (row: Record<string, unknown>): Promise<number | null> => {
      const source = text(row.source_id, 100);
      const name = text(row.name, 200);
      if (!source || !name) return null;
      const key = nameKey(name);
      const id = bySource.get(source) ?? byName.get(key);
      const details = [text(row.contact, 200), text(row.address, 600), text(row.email, 200), text(row.phone, 60)];
      const step = `${source} ${details.some(Boolean)}`;
      if (id !== undefined && finished.has(step)) return id;
      finished.add(step);

      if (id === undefined) {
        const [added] = await query<{ id: number }>(
          `INSERT INTO clients (source_id, source_name, name, contact, address, email, phone)
           VALUES ($1, $2, $2, $3, $4, $5, $6) RETURNING id`, [source, name, ...details]);
        result.clientsAdded += 1;
        bySource.set(source, added.id);
        byName.set(key, added.id);
        linked.add(added.id);
        return added.id;
      }
      if (!bySource.has(source)) {
        if (linked.has(id)) {
          await query('INSERT INTO client_aliases (client_id, source_id, name_key) VALUES ($1, $2, $3)', [id, source, key]);
        } else {
          await query('UPDATE clients SET source_id = $1 WHERE id = $2', [source, id]);
          linked.add(id);
        }
        bySource.set(source, id);
      }
      // A client renamed in the other system gets the new name here. If someone already typed
      // that company by hand, the two become one; another imported client is left alone.
      const twin = byName.get(key) ?? id;
      if (renamed.has(source) && renamed.get(source) !== name
        && (twin === id || (!linked.has(twin) && await this.absorb(query, id, twin)))) {
        for (const map of [bySource, byName]) {
          for (const [from, to] of map) if (to === twin) map.set(from, id);
        }
        await query('UPDATE clients SET name = $1, source_name = $1 WHERE id = $2', [name, id]);
        renamed.set(source, name);
        byName.set(key, id);
      }
      await query(
        `UPDATE clients SET
           contact = CASE WHEN contact = '' THEN $1 ELSE contact END,
           address = CASE WHEN address = '' THEN $2 ELSE address END,
           email = CASE WHEN email = '' THEN $3 ELSE email END,
           phone = CASE WHEN phone = '' OR (phone LIKE '+1%' AND $4 <> '') THEN $4 ELSE phone END
         WHERE id = $5`, [...details, id]);
      return id;
    };
  }

  /** Moves everything from a client typed by hand to the imported one. False if a person said they differ. */
  private async absorb(query: Query, id: number, twin: number): Promise<boolean> {
    const pair = [id, twin].sort((a, b) => a - b);
    if ((await query('SELECT 1 FROM client_distinct WHERE a = $1 AND b = $2', pair)).length) return false;
    await query('UPDATE quotes SET client_id = $1 WHERE client_id = $2', [id, twin]);
    await query('UPDATE invoices SET client_id = $1 WHERE client_id = $2', [id, twin]);
    await query(
      `INSERT INTO store_clients (store_id, client_id)
       SELECT store_id, $1::int FROM store_clients WHERE client_id = $2 ON CONFLICT DO NOTHING`, [id, twin]);
    await query('UPDATE client_aliases SET client_id = $1 WHERE client_id = $2', [id, twin]);
    // What was typed by hand wins, as it is what earlier PDFs showed
    await query(
      `UPDATE clients c SET contact = COALESCE(NULLIF(t.contact, ''), c.contact),
         address = COALESCE(NULLIF(t.address, ''), c.address), email = COALESCE(NULLIF(t.email, ''), c.email),
         phone = COALESCE(NULLIF(t.phone, ''), c.phone),
         invoice_last = CASE WHEN t.invoice_code <> '' THEN t.invoice_last ELSE c.invoice_last END,
         invoice_code = COALESCE(NULLIF(t.invoice_code, ''), c.invoice_code)
       FROM clients t WHERE c.id = $1 AND t.id = $2`, [id, twin]);
    await query('DELETE FROM clients WHERE id = $1', [twin]);
    return true;
  }
}
