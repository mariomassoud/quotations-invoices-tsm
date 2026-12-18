import { Injectable, NotFoundException } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { CompanyService } from './company.service';
import { DatabaseService } from './database.service';
import { buildInvoicePdf } from './invoice-pdf';
import { buildInvoiceXlsx } from './invoice-xlsx';
import { Client, Invoice, asRow, calculate, cleanInvoice, fail, idList, missingForInvoice, nextNumber } from './quote';

const ALREADY_USED = '23505'; // Postgres code: the value has to be unique
const GONE = 'That invoice no longer exists.';

interface InvoiceRow {
  id: number;
  client_id: number | null;
  client: Client | null;
  data: Invoice;
  emailed_at?: string | null;
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly company: CompanyService,
  ) {}

  async list() {
    const rows = await this.db.query<InvoiceRow>(
      `SELECT i.id, i.client_id, to_jsonb(c) AS client, i.data,
         (SELECT to_char(max(e.sent_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM invoice_emails e WHERE e.invoice_id = i.id) AS emailed_at
       FROM invoices i LEFT JOIN clients c ON c.id = i.client_id
       ORDER BY i.id DESC`,
    );
    const company = await this.company.get();
    return rows.map(({ id, client_id, client, data, emailed_at }) => ({
      id,
      client_id,
      client: client?.name ?? '',
      number: data.number,
      work_order: data.work_order,
      date: data.date,
      store_name: data.store_name,
      store_address: data.store_address,
      currency: data.currency,
      total: calculate(data).total,
      missing: missingForInvoice(data, client, company),
      emailed_at: emailed_at ?? null, // the last time it was emailed
    }));
  }

  /** '' when the client has no invoice code yet. */
  async next(clientId: number): Promise<string> {
    const client = await this.clients.find(clientId);
    if (!client?.invoice_code) return '';
    const rows = await this.db.query<{ number: string }>('SELECT number FROM invoices');
    return nextNumber(client.invoice_code, client.invoice_last, rows.map((row) => row.number));
  }

  private async load(id: number) {
    const [row] = await this.db.query<InvoiceRow>('SELECT * FROM invoices WHERE id = $1', [id]);
    if (!row) throw new NotFoundException(GONE);
    const client = row.client_id === null ? null : await this.clients.find(row.client_id);
    const company = await this.company.get();
    return { row, client, company, missing: missingForInvoice(row.data, client, company) };
  }

  async get(id: number) {
    const { row, missing } = await this.load(id);
    return { id: row.id, client_id: row.client_id, data: row.data, missing };
  }

  async save(id: number | null, body: unknown) {
    const invoice = cleanInvoice(body);
    const clientId = asRow(body).client_id ?? null;
    if (clientId !== null && !(Number.isInteger(clientId) && await this.clients.find(clientId as number))) {
      fail('That client no longer exists. Choose another one.');
    }
    const values = [clientId, invoice.number, JSON.stringify(invoice), calculate(invoice).total];
    try {
      const [saved] = id === null
        ? await this.db.query<{ id: number }>(
          'INSERT INTO invoices (client_id, number, data, total) VALUES ($1, $2, $3, $4) RETURNING id', values)
        : await this.db.query<{ id: number }>(
          `UPDATE invoices SET client_id = $1, number = $2, data = $3, total = $4, updated_at = now()
           WHERE id = $5 RETURNING id`, [...values, id]);
      if (!saved) throw new NotFoundException(GONE);
      return this.get(saved.id);
    } catch (error) {
      if ((error as { code?: string }).code !== ALREADY_USED) throw error;
      fail(`${invoice.number} is already used on another invoice. Change the invoice number.`);
    }
  }

  async remove(id: number) {
    await this.db.query('DELETE FROM invoices WHERE id = $1', [id]);
  }

  async removeMany(body: unknown) {
    await this.db.query('DELETE FROM invoices WHERE id = ANY($1::int[])', [idList(body)]);
  }

  async file(id: number, type: 'pdf' | 'xlsx') {
    const { row, client, company, missing } = await this.load(id);
    if (missing || !client) fail(missing ?? 'Choose a client.');
    const build = type === 'pdf' ? buildInvoicePdf : buildInvoiceXlsx;
    const file = await build(row.data, client, company, await this.company.logo());
    return { file, name: `${row.data.number.replace(/ /g, '-')}.${type}` };
  }
}
