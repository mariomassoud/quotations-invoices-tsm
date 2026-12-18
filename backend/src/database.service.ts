import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
import { INVOICE_CODES } from './invoice-codes';
import { nameKey } from './names';

export type Query = <T>(sql: string, values?: unknown[]) => Promise<T[]>;

const DOCKER_DATABASE = 'postgres://quotations:quotations@127.0.0.1:5544/quotations';

// Created on first start. Safe to run every time.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS company (
    id integer PRIMARY KEY CHECK (id = 1),
    details jsonb NOT NULL DEFAULT '{}',
    logo bytea
  );
  INSERT INTO company (id) VALUES (1) ON CONFLICT DO NOTHING;

  CREATE TABLE IF NOT EXISTS clients (
    id serial PRIMARY KEY,
    name text NOT NULL,
    contact text NOT NULL,
    address text NOT NULL,
    email text NOT NULL,
    phone text NOT NULL
  );

  CREATE TABLE IF NOT EXISTS quotes (
    id serial PRIMARY KEY,
    client_id integer REFERENCES clients(id),
    work_order text NOT NULL,
    data jsonb NOT NULL,
    total numeric(20, 4) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  -- source_id is the record's id in the system it was imported from
  ALTER TABLE clients ADD COLUMN IF NOT EXISTS source_id text UNIQUE;
  -- source_name is the name last received from that system, to notice when it is renamed there
  ALTER TABLE clients ADD COLUMN IF NOT EXISTS source_name text;

  -- invoice_code is null until it is first set. invoice_last is the last number used before this app.
  ALTER TABLE clients ADD COLUMN IF NOT EXISTS invoice_code text;
  ALTER TABLE clients ADD COLUMN IF NOT EXISTS invoice_last integer NOT NULL DEFAULT 0;
  -- Other names a client goes by, and the email domains its people write from, for recognizing it in
  -- pasted text and in Gmail. Kept here only: the hourly update from the other system leaves them alone.
  ALTER TABLE clients ADD COLUMN IF NOT EXISTS other_names text[] NOT NULL DEFAULT '{}';
  ALTER TABLE clients ADD COLUMN IF NOT EXISTS domains text[] NOT NULL DEFAULT '{}';

  CREATE TABLE IF NOT EXISTS invoices (
    id serial PRIMARY KEY,
    client_id integer REFERENCES clients(id),
    number text NOT NULL,
    data jsonb NOT NULL,
    total numeric(20, 4) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS invoices_number ON invoices (number) WHERE number <> '';
  CREATE INDEX IF NOT EXISTS invoices_client_id ON invoices (client_id);

  CREATE TABLE IF NOT EXISTS users (
    id serial PRIMARY KEY,
    email text NOT NULL UNIQUE,
    name text NOT NULL,
    password text NOT NULL
  );
  -- token is a hash, so a copy of the database can't be used to sign in
  CREATE TABLE IF NOT EXISTS sessions (
    token text PRIMARY KEY,
    user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );

  CREATE TABLE IF NOT EXISTS stores (
    id serial PRIMARY KEY,
    source_id text UNIQUE,
    number text NOT NULL,
    name text NOT NULL,
    address text NOT NULL,
    phone text NOT NULL,
    contact text NOT NULL
  );

  CREATE TABLE IF NOT EXISTS store_clients (
    store_id integer NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    client_id integer NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    PRIMARY KEY (store_id, client_id)
  );

  -- Other names and ids of a client, kept when two clients are merged
  CREATE TABLE IF NOT EXISTS client_aliases (
    id serial PRIMARY KEY,
    client_id integer NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    source_id text UNIQUE,
    name_key text NOT NULL
  );

  -- Pairs with similar names that a person said are different companies
  CREATE TABLE IF NOT EXISTS client_distinct (
    a integer NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    b integer NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    PRIMARY KEY (a, b)
  );

  CREATE TABLE IF NOT EXISTS sync_state (
    id integer PRIMARY KEY CHECK (id = 1),
    finished_at timestamptz NOT NULL
  );
  CREATE INDEX IF NOT EXISTS quotes_client_id ON quotes (client_id);

  -- Each time an invoice was emailed, and to whom
  CREATE TABLE IF NOT EXISTS invoice_emails (
    id serial PRIMARY KEY,
    invoice_id integer NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    sent_at timestamptz NOT NULL DEFAULT now(),
    sent_by text NOT NULL,
    recipients text[] NOT NULL,
    cc text[] NOT NULL,
    subject text NOT NULL
  );
  CREATE INDEX IF NOT EXISTS invoice_emails_invoice_id ON invoice_emails (invoice_id);

  -- Addresses invoices were sent to, offered again for the same client's next invoice
  CREATE TABLE IF NOT EXISTS client_emails (
    client_id integer NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    email text NOT NULL,
    used_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS client_emails_address ON client_emails (client_id, lower(email));
  -- The names of the extra files sent, such as completion pictures (the files themselves are not kept)
  ALTER TABLE invoice_emails ADD COLUMN IF NOT EXISTS files text[] NOT NULL DEFAULT '{}';

  -- The sender name and the signature of invoice emails, as last chosen
  CREATE TABLE IF NOT EXISTS email_settings (
    id integer PRIMARY KEY CHECK (id = 1),
    look jsonb NOT NULL DEFAULT '{}'
  );
  INSERT INTO email_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
  -- A logo only for emails, kept small. Without one, emails use the company logo.
  ALTER TABLE email_settings ADD COLUMN IF NOT EXISTS logo bytea;

  -- Gmail conversations whose reply draft got a quotation, or what was missing
  CREATE TABLE IF NOT EXISTS gmail_quotes (
    thread_id text PRIMARY KEY,
    subject text NOT NULL DEFAULT '',
    quote_id integer REFERENCES quotes(id) ON DELETE SET NULL,
    problem text,
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE gmail_quotes ADD COLUMN IF NOT EXISTS fingerprint text;
  CREATE TABLE IF NOT EXISTS gmail_accounts (account text PRIMARY KEY, since timestamptz NOT NULL DEFAULT now());
  CREATE INDEX IF NOT EXISTS quotes_work_order ON quotes (work_order);
`;

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly pool = new Pool({
    connectionString: process.env.DATABASE_URL || DOCKER_DATABASE,
  });

  async onModuleInit() {
    // Without this, losing an idle connection would stop the whole back end.
    this.pool.on('error', (error) => console.error('Database connection lost:', error.message));
    try {
      await this.pool.query(SCHEMA);
      await this.fillInvoiceCodes();
    } catch (error) {
      console.error('\nCould not set up the Postgres database. Is it running? Try: npm run db\n');
      throw error;
    }
  }

  /** Gives clients the code and last number from the Excel invoices. Never changes one that was set before. */
  private async fillInvoiceCodes() {
    const clients = await this.query<{ id: number; name: string }>('SELECT id, name FROM clients WHERE invoice_code IS NULL');
    for (const { id, name } of clients) {
      const known = INVOICE_CODES.find(([client]) => nameKey(client) === nameKey(name));
      if (known) await this.query('UPDATE clients SET invoice_code = $1, invoice_last = $2 WHERE id = $3', [known[1], known[2], id]);
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async query<T>(sql: string, values: unknown[] = []): Promise<T[]> {
    const result = await this.pool.query(sql, values);
    return result.rows as T[];
  }

  /** Runs several steps as one: either all of them are saved or none. */
  async transaction<T>(steps: (query: Query) => Promise<T>): Promise<T> {
    const connection = await this.pool.connect();
    const query: Query = async <R>(sql: string, values: unknown[] = []) =>
      (await connection.query(sql, values)).rows as R[];
    try {
      await query('BEGIN');
      const result = await steps(query);
      await query('COMMIT');
      return result;
    } catch (error) {
      await query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }
  }
}
