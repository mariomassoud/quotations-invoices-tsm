import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { looksAlike, nameKey } from './names';
import { Client, asRow, cleanClient, fail } from './quote';

const STILL_IN_USE = '23503'; // Postgres code: another row refers to this one

@Injectable()
export class ClientsService {
  constructor(private readonly db: DatabaseService) {}

  list(): Promise<Client[]> {
    return this.db.query<Client>(
      `SELECT c.*, (SELECT count(*)::int FROM quotes q WHERE q.client_id = c.id) AS quotes,
         (SELECT count(*)::int FROM invoices i WHERE i.client_id = c.id) AS invoices,
         (SELECT count(*)::int FROM store_clients l WHERE l.client_id = c.id) AS stores
       FROM clients c ORDER BY lower(c.name), c.id`,
    );
  }

  async find(id: number): Promise<Client | null> {
    const [client] = await this.db.query<Client>('SELECT * FROM clients WHERE id = $1', [id]);
    return client ?? null;
  }

  async create(body: unknown): Promise<Client> {
    const c = cleanClient(body);
    const [alias] = await this.db.query<{ client_id: number }>(
      'SELECT client_id FROM client_aliases WHERE name_key = $1', [nameKey(c.name)]);
    const same = (await this.list()).find((other) =>
      other.id === alias?.client_id || nameKey(other.name) === nameKey(c.name));
    if (same) fail(`You already have this client: ${same.name}.`);
    const [client] = await this.db.query<Client>(
      `INSERT INTO clients (name, contact, address, email, phone, invoice_code, invoice_last, other_names, domains)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [c.name, c.contact, c.address, c.email, c.phone, c.invoice_code, c.invoice_last, c.other_names, c.domains],
    );
    return client;
  }

  async update(id: number, body: unknown): Promise<Client> {
    const c = cleanClient(body);
    const [client] = await this.db.query<Client>(
      `UPDATE clients SET name = $1, contact = $2, address = $3, email = $4, phone = $5,
         invoice_code = $6, invoice_last = $7, other_names = $8, domains = $9
       WHERE id = $10 RETURNING *`,
      [c.name, c.contact, c.address, c.email, c.phone, c.invoice_code, c.invoice_last, c.other_names, c.domains, id],
    );
    if (!client) throw new NotFoundException('That client no longer exists.');
    return client;
  }

  async remove(id: number) {
    try {
      await this.db.query('DELETE FROM clients WHERE id = $1', [id]);
    } catch (error) {
      if ((error as { code?: string }).code !== STILL_IN_USE) throw error;
      fail("This client has quotations or invoices, so it can't be deleted.");
    }
  }

  /** Pairs of clients with similar names that nobody has looked at yet. */
  async duplicates(): Promise<[Client, Client][]> {
    const clients = await this.list();
    const settled = new Set((await this.db.query<{ a: number; b: number }>('SELECT a, b FROM client_distinct'))
      .map(({ a, b }) => `${a} ${b}`));
    const pairs: [Client, Client][] = [];
    clients.forEach((one, n) => clients.slice(n + 1).forEach((other) => {
      const pair = [one.id, other.id].sort((x, y) => x - y).join(' ');
      if (!settled.has(pair) && looksAlike(one.name, other.name)) pairs.push([one, other]);
    }));
    return pairs;
  }

  private async pair(one: unknown, other: unknown): Promise<[Client, Client]> {
    const ids = [one, other].map((id) => (Number.isInteger(id) ? id as number : 0));
    const [a, b] = [await this.find(ids[0]), await this.find(ids[1])];
    if (!a || !b) throw new NotFoundException('That client no longer exists.');
    if (a.id === b.id) fail('Choose two different clients.');
    return [a, b];
  }

  async markDistinct(body: unknown) {
    const { a, b } = asRow(body);
    const ids = (await this.pair(a, b)).map((client) => client.id).sort((x, y) => x - y);
    await this.db.query('INSERT INTO client_distinct (a, b) VALUES ($1, $2) ON CONFLICT DO NOTHING', ids);
  }

  /** Makes two clients one: the kept client gets the other's quotations, stores and missing details. */
  async merge(keepId: number, body: unknown): Promise<Client> {
    const [keep, other] = await this.pair(keepId, asRow(body).other);
    return this.db.transaction(async (query) => {
      await query('UPDATE quotes SET client_id = $1 WHERE client_id = $2', [keep.id, other.id]);
      await query('UPDATE invoices SET client_id = $1 WHERE client_id = $2', [keep.id, other.id]);
      await query(
        `INSERT INTO store_clients (store_id, client_id)
         SELECT store_id, $1::int FROM store_clients WHERE client_id = $2 ON CONFLICT DO NOTHING`, [keep.id, other.id]);
      // Remembering the other name and id stops the next update from adding the client again
      await query('UPDATE client_aliases SET client_id = $1 WHERE client_id = $2', [keep.id, other.id]);
      const [{ source_id: source }] = await query<{ source_id: string | null }>(
        'SELECT source_id FROM clients WHERE id = $1', [other.id]);
      await query('DELETE FROM clients WHERE id = $1', [other.id]);
      await query('INSERT INTO client_aliases (client_id, source_id, name_key) VALUES ($1, $2, $3)',
        [keep.id, source, nameKey(other.name)]);
      const code = keep.invoice_code ? keep : other;
      // The other client's name becomes one of the other names, and its domains are kept
      const names = [...new Map([...keep.other_names, other.name, ...other.other_names]
        .filter((name) => name.toLowerCase() !== keep.name.toLowerCase())
        .map((name) => [name.toLowerCase(), name])).values()];
      const domains = [...new Set([...keep.domains, ...other.domains])];
      const [merged] = await query<Client>(
        `UPDATE clients SET contact = $1, address = $2, email = $3, phone = $4, invoice_code = $5, invoice_last = $6,
           other_names = $7, domains = $8
         WHERE id = $9 RETURNING *`,
        [keep.contact || other.contact, keep.address || other.address, keep.email || other.email,
          keep.phone || other.phone, code.invoice_code, code.invoice_last, names, domains, keep.id]);
      return merged;
    });
  }
}
