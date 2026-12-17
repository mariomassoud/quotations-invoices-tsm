export interface Item {
  description: string;
  quantity: string;
  price: string;
}

export interface Part {
  title: string;
  findings: string;
  note: string;
  scope: string;
  items: Item[];
}

export interface Option {
  label: string;
  sign: '+' | '-';
  kind: 'percent' | 'amount';
  value: string;
}

export type Kind = 'quotation' | 'increase';

export interface Quote {
  kind: Kind;
  work_order: string;
  date: string;
  subject: string;
  store_name: string;
  store_address: string;
  currency: string;
  tax_name: string;
  tax_rate: string;
  parts: Part[];
  options: Option[];
}

export interface SavedQuote {
  id: number;
  client_id: number | null;
  data: Quote;
  missing: string | null;
}

export interface QuoteSummary {
  id: number;
  client_id: number | null;
  client: string;
  contact: string;
  kind: Kind;
  work_order: string;
  date: string;
  subject: string;
  store_name: string;
  store_address: string;
  currency: string;
  total: string;
  parts: { title: string; total: string }[];
  lines: string[];
  missing: string | null;
}

export interface Totals {
  parts: { lines: string[]; total: string }[];
  subtotal: string;
  options: string[];
  tax: string;
  total: string;
}

export interface ClientDetails {
  name: string;
  contact: string;
  address: string;
  email: string;
  phone: string;
}

export interface Client extends ClientDetails {
  id: number;
  quotes?: number; // how many quotations and stores they have, in the list of clients
  stores?: number;
  source_id?: string | null; // set when the client came from the other system
}

export interface StoreDetails {
  number: string;
  name: string;
  address: string;
  phone: string;
  contact: string;
  client_ids: number[];
}

export interface Store extends StoreDetails {
  id: number;
  imported: boolean;
}

export interface Company {
  name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  tax_id: string;
  color: string;
  paper: string;
  currency: string;
  tax_name: string;
  tax_rate: string;
}
