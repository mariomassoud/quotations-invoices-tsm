import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';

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
    } catch (error) {
      console.error('\nCould not set up the Postgres database. Is it running? Try: npm run db\n');
      throw error;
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
