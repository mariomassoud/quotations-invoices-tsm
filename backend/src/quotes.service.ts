import { Injectable, NotFoundException } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { CompanyService } from './company.service';
import { DatabaseService } from './database.service';
import { buildPdf } from './pdf';
import { Client, Quote, asRow, calculate, cleanQuote, fail, idList, missingForPdf } from './quote';

/** Quotations saved before there were increases have no kind. */
const withKind = (row: QuoteRow): QuoteRow => ({ ...row, data: { ...row.data, kind: row.data.kind ?? 'quotation' } });

interface QuoteRow {
  id: number;
  client_id: number | null;
  client: Client | null;
  data: Quote;
  total: string;
}

@Injectable()
export class QuotesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly company: CompanyService,
  ) {}

  async list() {
    const rows = await this.db.query<QuoteRow>(
      `SELECT q.id, q.client_id, to_jsonb(c) AS client, q.data
       FROM quotes q LEFT JOIN clients c ON c.id = q.client_id
       ORDER BY q.id DESC`,
    );
    const company = await this.company.get();
    const invoices = await this.db.query<{ id: number; number: string; quote_ids: number[] | null }>(
      "SELECT id, number, data->'quote_ids' AS quote_ids FROM invoices ORDER BY id");
    return rows.map(withKind).map(({ id, client_id, client, data }) => {
      const totals = calculate(data);
      return {
        id,
        client_id,
        client: client?.name ?? '',
        contact: client?.contact ?? '',
        kind: data.kind,
        work_order: data.work_order,
        date: data.date,
        subject: data.subject,
        store_name: data.store_name,
        store_address: data.store_address,
        currency: data.currency,
        total: totals.total,
        parts: data.parts.map((part, n) => ({ title: part.title, total: totals.parts[n].total })),
        lines: data.parts.flatMap((part) => part.items.map((item) => item.description)),
        missing: missingForPdf(data, client, company),
        invoices: invoices.filter((invoice) => invoice.quote_ids?.includes(id)).map(({ id: key, number }) => ({ id: key, number })),
      };
    });
  }

  /** The same maths as the PDF, used for the live totals on screen. */
  totals(body: unknown) {
    return calculate(cleanQuote(body));
  }

  private async load(id: number) {
    const [found] = await this.db.query<QuoteRow>('SELECT * FROM quotes WHERE id = $1', [id]);
    if (!found) throw new NotFoundException('That quotation no longer exists.');
    const row = withKind(found);
    const client = row.client_id === null ? null : await this.clients.find(row.client_id);
    const company = await this.company.get();
    return { row, client, company, missing: missingForPdf(row.data, client, company) };
  }

  async get(id: number) {
    const { row, missing } = await this.load(id);
    return { id: row.id, client_id: row.client_id, data: row.data, missing };
  }

  async save(id: number | null, body: unknown) {
    const quote = cleanQuote(body);
    const clientId = asRow(body).client_id ?? null;
    if (clientId !== null && !(Number.isInteger(clientId) && await this.clients.find(clientId as number))) {
      fail('That client no longer exists. Choose another one.');
    }
    const values = [clientId, quote.work_order, JSON.stringify(quote), calculate(quote).total];
    const [saved] = id === null
      ? await this.db.query<{ id: number }>(
        'INSERT INTO quotes (client_id, work_order, data, total) VALUES ($1, $2, $3, $4) RETURNING id', values)
      : await this.db.query<{ id: number }>(
        `UPDATE quotes SET client_id = $1, work_order = $2, data = $3, total = $4, updated_at = now()
         WHERE id = $5 RETURNING id`, [...values, id]);
    if (!saved) throw new NotFoundException('That quotation no longer exists.');
    return this.get(saved.id);
  }

  async remove(id: number) {
    await this.db.query('DELETE FROM quotes WHERE id = $1', [id]);
  }

  async removeMany(body: unknown) {
    await this.db.query('DELETE FROM quotes WHERE id = ANY($1::int[])', [idList(body)]);
  }

  async pdf(id: number) {
    const { row, client, company, missing } = await this.load(id);
    if (missing || !client) fail(missing ?? 'Choose a client.');
    const file = await buildPdf(row.data, client, company, await this.company.logo());
    const safe = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    const name = [row.data.kind === 'increase' ? 'Increase' : 'Quotation', safe(row.data.work_order), safe(row.data.store_name)].filter(Boolean).join('-');
    return { file, name: `${name}.pdf` };
  }
}
